/*
 * Schedules that start an agent, a pipeline or a task stage at a set time, or when a new issue or pull request
 * appears. They fire only while a window is visible and not minimised (and not while the screen is locked), so the
 * light rule holds: there are no webhooks and nothing runs after the app is closed. Clock and event state live in
 * `schedules.json` in the data folder. An event schedule first records the issues or pull requests that exist (its
 * baseline, also when there are none) and fires on one that appears later; a tick whose list could not be read (no
 * `gh`, the network switch, a failed or unreadable answer) changes nothing, so a later answer is not taken for news.
 * A schedule with a gate runs that command in the project folder before it fires and starts nothing unless the command
 * exits with 0, so a run without work spends no tokens. An idle or broken gate uses up the run, so it is asked again at
 * the next one and not on every tick; the numbers of new issues or pull requests are in `SKRIBLY_NEW_ITEMS`.
 * A due run is used up before its gate and its action start: the last run and the seen ids are saved first, so an action
 * that fails, or an app closed during it, says so once and does not start again every 30 seconds.
 * A tick saves only what it changed (the last run, the seen ids and the answer of the gate) into the list as it is at that
 * moment, so a schedule saved or removed while an action ran is neither lost nor brought back.
 */
import { randomUUID } from 'node:crypto'
import { BrowserWindow, Notification, powerMonitor } from 'electron'
import type { AgentId, AppSchedule, Task } from '@shared/types'
import { gateResult, isClockDue, parseSchedule, parseSchedules } from '@shared/app-schedule'
import { run, which } from '../env'
import { shellOf } from '../shell'
import { emit } from '../bus'
import { readJson, writeJson } from '../store'
import { ghRun } from './gh-account'
import { isNetworkSwitchOn, guard } from './network'
import { getProject } from './projects'
import { pipelineRun, pipelinesList } from './pipelines'
import { createTerminal } from './pty'
import { runTaskStage } from './task-stage'
import { localTasks } from './tasks'
import { mt } from './ui-language'

const FILE = 'schedules'
const POLL_MS = 30_000
const GATE_LIMIT_MS = 60_000

let timer: ReturnType<typeof setInterval> | undefined
let locked = false
let ticking = false

const windowOpen = (): boolean =>
  BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.isVisible() && !w.isMinimized())

const load = (): AppSchedule[] => parseSchedules(readJson<AppSchedule[]>(FILE, []))

const save = (list: AppSchedule[]): AppSchedule[] => {
  const next = parseSchedules(list)
  writeJson(FILE, next)
  emit('schedule:list', next)
  return next
}

export const scheduleList = (): AppSchedule[] => load()

export function scheduleSave(input: unknown): AppSchedule {
  const row =
    input && typeof input === 'object'
      ? Object.assign({}, input, { id: (input as { id?: string }).id || randomUUID() })
      : input
  const schedule = parseSchedule(row)
  if (!schedule) throw new Error('Niepoprawny harmonogram.')
  const list = load().filter((item) => item.id !== schedule.id)
  list.push(schedule)
  save(list)
  return schedule
}

export function scheduleRemove(id: string): AppSchedule[] {
  return save(load().filter((item) => item.id !== id))
}

function notify(title: string, body: string): void {
  try {
    new Notification({ title, body }).show()
  } catch {
    return
  }
}

async function listNew(
  projectId: string,
  kind: 'issue' | 'pr'
): Promise<Array<{ id: string; title: string }> | undefined> {
  if (isNetworkSwitchOn()) return undefined
  const gh = which('gh')
  if (!gh) return undefined
  guard('pull-requests')
  const args =
    kind === 'issue'
      ? ['issue', 'list', '--limit', '20', '--json', 'number,title']
      : ['pr', 'list', '--limit', '20', '--json', 'number,title']
  const result = await ghRun(gh, args, { cwd: getProject(projectId).path, timeout: 20_000 })
  if (result.code !== 0) return undefined
  let rows: Array<{ number?: number; title?: string }>
  try {
    rows = JSON.parse(result.stdout || '[]') as Array<{ number?: number; title?: string }>
  } catch {
    return undefined
  }
  if (!Array.isArray(rows)) return undefined
  return rows
    .filter((row) => typeof row.number === 'number')
    .map((row) => ({ id: String(row.number), title: row.title || `#${row.number}` }))
}

async function fire(schedule: AppSchedule): Promise<void> {
  const action = schedule.action
  const project = getProject(action.projectId)
  if (action.kind === 'pipeline') {
    const pipeline = pipelinesList().find((item) => item.id === action.pipelineId)
    if (!pipeline || !action.goal) throw new Error('Nie ma takiego potoku.')
    await pipelineRun({ pipelineId: pipeline.id, projectId: project.id, goal: action.goal })
    return
  }
  if (action.kind === 'agent') {
    if (!action.agent) throw new Error('Brak agenta w harmonogramie.')
    await createTerminal({
      kind: action.agent as AgentId,
      cwd: project.path,
      projectId: project.id,
      title: schedule.name || 'Harmonogram',
      prompt: action.prompt
    })
    return
  }
  const key = action.taskKey
  const stage = action.stage
  const agent = action.agent
  if (!key || !stage || !agent) throw new Error('Brak zadania w harmonogramie.')
  const local = localTasks(project.id).find((item) => item.key === key)
  const task: Task = {
    key,
    trackerId: 'local',
    trackerKind: 'local',
    title: local?.title || key,
    status: local?.stage || '',
    url: '',
    updated: local?.updated || new Date().toISOString(),
    labels: []
  }
  await runTaskStage({ projectId: project.id, task, agent: agent as AgentId, stage })
}

async function passesGate(schedule: AppSchedule, items: string[] = []): Promise<boolean> {
  if (!schedule.gate) return true
  const [file, args] = shellOf(schedule.gate)
  const started = Date.now()
  const { code } = await run(file, args, {
    cwd: getProject(schedule.action.projectId).path,
    timeout: GATE_LIMIT_MS,
    env: { SKRIBLY_NEW_ITEMS: items.join(' ') }
  })
  const result = gateResult(code, Date.now() - started >= GATE_LIMIT_MS)
  schedule.lastGate = { at: new Date().toISOString(), result }
  if (result === 'failed')
    notify(mt('Harmonogram'), `${schedule.name || schedule.gate}: ${mt('skrypt sprawdzający nie zadziałał')}`)
  return result === 'work' && Boolean(load().find((item) => item.id === schedule.id)?.enabled)
}

type Ticked = Pick<AppSchedule, 'lastRunAt' | 'seenIds' | 'lastGate'>

function mergeTick(before: AppSchedule[], after: AppSchedule[]): AppSchedule[] {
  const ticked = new Map<string, Ticked>()
  for (const [index, schedule] of after.entries()) {
    const old = before[index]
    const changes: Ticked = {}
    if (schedule.lastRunAt !== old?.lastRunAt) changes.lastRunAt = schedule.lastRunAt
    if (schedule.seenIds !== old?.seenIds) changes.seenIds = schedule.seenIds
    if (schedule.lastGate !== old?.lastGate) changes.lastGate = schedule.lastGate
    if (Object.keys(changes).length) ticked.set(schedule.id, changes)
  }
  return load().map((schedule) => {
    const changes = ticked.get(schedule.id)
    return changes ? Object.assign({}, schedule, changes) : schedule
  })
}

function useUp(schedule: AppSchedule, changes: Ticked): void {
  Object.assign(schedule, changes)
  save(load().map((item) => (item.id === schedule.id ? Object.assign({}, item, changes) : item)))
}

async function runDue(): Promise<void> {
  if (ticking || locked || !windowOpen()) return
  ticking = true
  try {
    const list = load()
    const now = new Date()
    const stamp = now.toISOString()
    const next = list.map((item) => Object.assign({}, item))
    await Promise.all(
      next.map(async (schedule) => {
        try {
          if (schedule.trigger.kind === 'new-issue' || schedule.trigger.kind === 'new-pull-request') {
            if (!schedule.enabled) return
            const kind = schedule.trigger.kind === 'new-issue' ? 'issue' : 'pr'
            const items = await listNew(schedule.action.projectId, kind)
            if (items === undefined) return
            if (schedule.seenIds === undefined) {
              schedule.seenIds = items.map((item) => item.id)
              return
            }
            const seen = new Set(schedule.seenIds)
            const fresh = items.filter((item) => !seen.has(item.id))
            if (!fresh.length) return
            useUp(schedule, {
              lastRunAt: stamp,
              seenIds: [...fresh.map((item) => item.id), ...seen].slice(0, 50)
            })
            const go = await passesGate(
              schedule,
              fresh.map((item) => item.id)
            )
            if (!go) return
            await fire(schedule)
            notify(mt('Harmonogram'), schedule.name || fresh[0]?.title || mt('Nowe zgłoszenie albo pull request'))
            emit('schedule:run', schedule)
            return
          }
          if (!isClockDue(schedule, now)) return
          useUp(schedule, { lastRunAt: stamp })
          if (!(await passesGate(schedule))) return
          await fire(schedule)
          notify(mt('Harmonogram'), schedule.name || mt('Uruchomiono zaplanowaną pracę.'))
          emit('schedule:run', schedule)
        } catch (error) {
          emit('schedule:error', {
            id: schedule.id,
            message: error instanceof Error ? error.message : String(error)
          })
        }
      })
    )
    save(mergeTick(list, next))
  } finally {
    ticking = false
  }
}

export function startAppScheduler(): void {
  if (timer) return
  locked = false
  watchLock(true)
  timer = setInterval(() => void runDue(), POLL_MS)
  void runDue()
}

export function stopAppScheduler(): void {
  if (timer) clearInterval(timer)
  timer = undefined
  watchLock(false)
}

function watchLock(on: boolean): void {
  try {
    if (on) {
      powerMonitor.on('lock-screen', onLock)
      powerMonitor.on('unlock-screen', onUnlock)
    } else {
      powerMonitor.off('lock-screen', onLock)
      powerMonitor.off('unlock-screen', onUnlock)
    }
  } catch {
    return
  }
}

function onLock(): void {
  locked = true
}

function onUnlock(): void {
  locked = false
  void runDue()
}
