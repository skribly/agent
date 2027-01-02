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
 *
 * When the limit brake holds Claude, a due run whose action starts Claude (agent, task stage, or the first stage of a
 * pipeline) is not used up: `lastRunAt` and `seenIds` stay unchanged, its gate command is not run, and the schedule
 * reports its transient `hold` on `scheduleList()` and `schedule:list`. The existing 30 s tick fires it once when the
 * hold ends; event schedules retain detected new items while held so events are never lost. `liftSchedule` fires one
 * waiting schedule immediately (and lifts a pipeline run as a whole) without touching any other held schedule.
 */
import { randomUUID } from 'node:crypto'
import { BrowserWindow, Notification, powerMonitor } from 'electron'
import type { AgentId, AppSchedule, LimitHold, Task } from '@shared/types'
import { gateResult, isClockDue, parseSchedule, parseSchedules, type ScheduleAction } from '@shared/app-schedule'
import { parseQuestion } from '@shared/pipeline-questions'
import { run, which } from '../env'
import { shellOf } from '../shell'
import { emit } from '../bus'
import { readJson, writeJson } from '../store'
import { ghRun } from './gh-account'
import { claudeHold } from './limit-brake'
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

interface EventItem {
  id: string
  title: string
}

interface HeldSchedule {
  hold: LimitHold
  fresh?: EventItem[]
}

let timer: ReturnType<typeof setInterval> | undefined
let locked = false
let ticking = false
const held = new Map<string, HeldSchedule>()
const firing = new Set<string>()

const windowOpen = (): boolean =>
  BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.isVisible() && !w.isMinimized())

const load = (): AppSchedule[] => parseSchedules(readJson<AppSchedule[]>(FILE, []))

const withHolds = (list: AppSchedule[]): AppSchedule[] =>
  list.map((item) => {
    const entry = held.get(item.id)
    return entry ? { ...item, hold: { ...entry.hold } } : item
  })

const save = (list: AppSchedule[]): AppSchedule[] => {
  const next = parseSchedules(list)
  writeJson(FILE, next)
  const visible = withHolds(next)
  emit('schedule:list', visible)
  return visible
}

export const scheduleList = (): AppSchedule[] => withHolds(load())

export function scheduleSave(input: unknown): AppSchedule {
  const row =
    input && typeof input === 'object'
      ? Object.assign({}, input, { id: (input as { id?: string }).id || randomUUID() })
      : input
  const schedule = parseSchedule(row)
  if (!schedule) throw new Error('Niepoprawny harmonogram.')
  held.delete(schedule.id)
  const list = load().filter((item) => item.id !== schedule.id)
  list.push(schedule)
  save(list)
  return schedule
}

export function scheduleRemove(id: string): AppSchedule[] {
  held.delete(id)
  return save(load().filter((item) => item.id !== id))
}

function notify(title: string, body: string): void {
  try {
    new Notification({ title, body }).show()
  } catch {
    return
  }
}

function actionStartsClaude(action: ScheduleAction): boolean {
  if (action.kind === 'agent' || action.kind === 'task-stage') return action.agent === 'claude'
  const pipeline = pipelinesList().find((item) => item.id === action.pipelineId)
  if (!pipeline || !pipeline.steps.length) return false
  const firstStage = Math.min(...pipeline.steps.map((s) => s.stage))
  return pipeline.steps.some(
    (s) =>
      s.stage === firstStage &&
      s.agent === 'claude' &&
      !parseQuestion({ ...s.question, prompt: s.question?.prompt || s.prompt })
  )
}

function mergeFresh(prev: EventItem[] | undefined, current: EventItem[], seen: Set<string>): EventItem[] {
  const out: EventItem[] = []
  const added = new Set<string>()
  for (const item of [...current, ...(prev ?? [])]) {
    if (seen.has(item.id) || added.has(item.id)) continue
    added.add(item.id)
    out.push(item)
  }
  return out
}

async function listNew(projectId: string, kind: 'issue' | 'pr'): Promise<EventItem[] | undefined> {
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

async function fire(schedule: AppSchedule, opts: { liftBrake?: boolean } = {}): Promise<void> {
  const action = schedule.action
  const project = getProject(action.projectId)
  if (action.kind === 'pipeline') {
    const pipeline = pipelinesList().find((item) => item.id === action.pipelineId)
    if (!pipeline || !action.goal) throw new Error('Nie ma takiego potoku.')
    await pipelineRun(
      { pipelineId: pipeline.id, projectId: project.id, goal: action.goal },
      opts.liftBrake ? 'lifted' : 'scheduled'
    )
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

async function executeSchedule(
  schedule: AppSchedule,
  opts: {
    stamp: string
    fresh?: EventItem[]
    seen?: Set<string>
    liftBrake?: boolean
    saveGate?: boolean
  }
): Promise<void> {
  const isEvent = schedule.trigger.kind === 'new-issue' || schedule.trigger.kind === 'new-pull-request'
  const fresh = opts.fresh ?? []
  const changes: Ticked = isEvent
    ? {
        lastRunAt: opts.stamp,
        seenIds: [...fresh.map((item) => item.id), ...(opts.seen ?? new Set(schedule.seenIds ?? []))].slice(0, 50)
      }
    : { lastRunAt: opts.stamp }
  firing.add(schedule.id)
  try {
    held.delete(schedule.id)
    useUp(schedule, changes)
    const go = await passesGate(schedule, isEvent ? fresh.map((item) => item.id) : [])
    if (opts.saveGate && schedule.lastGate) useUp(schedule, { lastGate: schedule.lastGate })
    if (!go) return
    await fire(schedule, opts.liftBrake ? { liftBrake: true } : undefined)
    const fallback = isEvent
      ? fresh[0]?.title || mt('Nowe zgłoszenie albo pull request')
      : mt('Uruchomiono zaplanowaną pracę.')
    notify(mt('Harmonogram'), schedule.name || fallback)
    emit('schedule:run', schedule)
  } finally {
    firing.delete(schedule.id)
  }
}

async function runDue(): Promise<void> {
  if (ticking || locked || !windowOpen()) return
  ticking = true
  try {
    const list = load()
    const knownIds = new Set(list.map((item) => item.id))
    for (const id of held.keys()) if (!knownIds.has(id)) held.delete(id)
    const now = new Date()
    const stamp = now.toISOString()
    const next = list.map((item) => Object.assign({}, item))
    await Promise.all(
      next.map(async (schedule) => {
        try {
          if (!schedule.enabled) {
            held.delete(schedule.id)
            return
          }
          if (firing.has(schedule.id)) return
          if (schedule.trigger.kind === 'new-issue' || schedule.trigger.kind === 'new-pull-request') {
            const kind = schedule.trigger.kind === 'new-issue' ? 'issue' : 'pr'
            const items = await listNew(schedule.action.projectId, kind)
            const current = load().find((item) => item.id === schedule.id)
            if (!current?.enabled || firing.has(schedule.id) || current.lastRunAt !== schedule.lastRunAt) {
              if (!current?.enabled) held.delete(schedule.id)
              return
            }
            const prev = held.get(schedule.id)
            if (items === undefined && !prev?.fresh?.length) return
            if (schedule.seenIds === undefined) {
              if (items !== undefined) schedule.seenIds = items.map((item) => item.id)
              return
            }
            const seen = new Set(schedule.seenIds)
            const currentFresh = items ? items.filter((item) => !seen.has(item.id)) : []
            const fresh = mergeFresh(prev?.fresh, currentFresh, seen)
            if (!fresh.length) {
              held.delete(schedule.id)
              return
            }
            const hold = actionStartsClaude(schedule.action) ? claudeHold('claude') : undefined
            if (hold) {
              held.set(schedule.id, { hold, fresh })
              return
            }
            await executeSchedule(schedule, { stamp, fresh, seen })
            return
          }
          if (!isClockDue(schedule, now) && !held.has(schedule.id)) return
          const hold = actionStartsClaude(schedule.action) ? claudeHold('claude') : undefined
          if (hold) {
            held.set(schedule.id, { hold })
            return
          }
          const current = load().find((item) => item.id === schedule.id)
          if (!current?.enabled || firing.has(schedule.id) || current.lastRunAt !== schedule.lastRunAt) return
          await executeSchedule(schedule, { stamp })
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

export async function liftSchedule(id: string): Promise<boolean> {
  const entry = held.get(id)
  const schedule = load().find((item) => item.id === id)
  if (!entry || !schedule || !schedule.enabled || firing.has(id)) return false
  const isEvent = schedule.trigger.kind === 'new-issue' || schedule.trigger.kind === 'new-pull-request'
  const seen = new Set(schedule.seenIds ?? [])
  const fresh = (entry.fresh ?? []).filter((item) => !seen.has(item.id))
  if (isEvent && !fresh.length) {
    held.delete(id)
    return false
  }
  await executeSchedule(schedule, {
    stamp: new Date().toISOString(),
    fresh,
    seen,
    liftBrake: true,
    saveGate: true
  })
  return true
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
