/*
 * What the agents did today, for the status bar: the service behind harnessState and the harness:changed event.
 *
 * It listens to what the app already knows and detects nothing on its own: the status of agent panes, in a terminal or
 * over ACP (pty.ts), the end of a chat turn (chat.ts) and the steps of pipeline runs (pipelines.ts). The rules, one
 * calendar day at a time, are in @shared/harness. The tallies of the day are kept in harness-day.json (ids and counts,
 * no text), so a restart in the middle of the day does not lose them.
 *
 * Nothing polls. A change sends one harness:changed, folded over FOLD_MS, and a window that is visible asks for the
 * state; a hidden one asks when it comes back. Asking also reads the use of today (dayUse in cost.ts, at most once a
 * minute, only agents whose history the person allowed) and sends another change when that number moved. Because the
 * use is up to a minute old, one more change follows SETTLE_MS after the last turn that ended. One timer waits for
 * midnight, so yesterday's numbers do not stay on the screen.
 */
import {
  dayTotals,
  markDay,
  nextPaneRun,
  paneMark,
  sanitizeDay,
  type HarnessDay,
  type HarnessMark,
  type HarnessState,
  type HarnessUse,
  type PaneRun
} from '@shared/harness'
import type { PipelineRun, TerminalInfo } from '@shared/types'
import { localDay } from '@shared/usage'
import { emit } from '../bus'
import { readJson, writeJson } from '../store'
import { listAcpPanes } from './acp/panes'
import { onChatRunningChange, onChatTurn, runningChatIds } from './chat'
import { dayUse } from './cost'
import { onPipelineRun, pipelineWaiting, runningPipelineIds } from './pipelines'
import { listTerminals, terminalEvents } from './pty'
import { onSettingsChange } from './settings'

const FILE = 'harness-day'
const FOLD_MS = 250
const SAVE_MS = 2000
const USE_TTL_MS = 60_000
const SETTLE_MS = USE_TTL_MS + 1000

type StepStatus = PipelineRun['steps'][number]['status']

let day: HarnessDay | undefined
let use: { day: string; value: HarnessUse } | undefined
let useRead = { day: '', at: 0 }
const panes = new Map<string, PaneRun>()
const steps = new Map<string, StepStatus>()
const timers: Partial<Record<'fold' | 'save' | 'settle' | 'midnight', NodeJS.Timeout>> = {}

const later = (name: keyof typeof timers, ms: number, run: () => void): void => {
  if (timers[name]) return
  timers[name] = setTimeout(() => {
    timers[name] = undefined
    run()
  }, ms)
  timers[name].unref()
}

const current = (): HarnessDay => (day ??= sanitizeDay(readJson<Record<string, unknown>>(FILE, {})))

function save(): void {
  clearTimeout(timers.save)
  timers.save = undefined
  try {
    writeJson(FILE, current())
  } catch {
    return
  }
}

const changed = (): void => later('fold', FOLD_MS, () => emit('harness:changed', {}))

function mark(id: string, what: HarnessMark): void {
  day = markDay(current(), localDay(Date.now()), id, what)
  later('save', SAVE_MS, save)
  clearTimeout(timers.settle)
  timers.settle = undefined
  later('settle', SETTLE_MS, changed)
  changed()
}

const isAgentPane = (t: TerminalInfo): boolean => !t.hidden && (Boolean(t.agent) || t.kind !== 'shell')

export function onPaneStatus(info: TerminalInfo): void {
  if (!isAgentPane(info)) return
  const now = Date.now()
  const before = panes.get(info.id)
  const what = paneMark(before, info, now)
  if (info.status === 'exited') panes.delete(info.id)
  else panes.set(info.id, nextPaneRun(before, info.status, now))
  if (what) mark(info.id, what)
}

export function onRun(run: PipelineRun): void {
  let moved = false
  for (const step of run.steps) {
    const key = `${run.id}:${step.stepId}`
    const before = steps.get(key)
    if (before === step.status) continue
    moved = true
    steps.set(key, step.status)
    if (before === 'running' && step.status === 'done') mark(run.id, 'turn')
    if (before === 'running' && step.status === 'failed') mark(run.id, 'failed')
  }
  if (run.status !== 'running') for (const step of run.steps) steps.delete(`${run.id}:${step.stepId}`)
  if (moved || run.status !== 'running') changed()
}

async function readUse(today: string): Promise<void> {
  const now = Date.now()
  if (useRead.day === today && now - useRead.at < USE_TTL_MS) return
  useRead = { day: today, at: now }
  const value = await dayUse().catch(() => undefined)
  const next = value && { day: today, value }
  if (JSON.stringify(next) === JSON.stringify(use)) return
  use = next
  changed()
}

export function harnessState(): HarnessState {
  const today = localDay(Date.now())
  const chats = runningChatIds()
  const runs = runningPipelineIds()
  const working = [...listTerminals(), ...listAcpPanes()].filter((t) => isAgentPane(t) && t.status === 'working')
  void readUse(today)
  return {
    day: today,
    today: dayTotals(current(), today, [...working.map((t) => t.id), ...chats, ...runs]),
    chats: chats.length,
    runs: runs.length,
    questions: pipelineWaiting(),
    ...(use?.day === today ? { use: use.value } : {})
  }
}

function waitForMidnight(): void {
  const next = new Date()
  next.setHours(24, 0, 1, 0)
  later('midnight', next.getTime() - Date.now(), () => {
    changed()
    waitForMidnight()
  })
}

let offs: Array<() => void> = []

export function startHarness(): void {
  terminalEvents.on('status', onPaneStatus)
  offs = [
    () => terminalEvents.off('status', onPaneStatus),
    onChatRunningChange(changed),
    onChatTurn((chatId, failed) => mark(chatId, failed ? 'failed' : 'turn')),
    onPipelineRun(onRun),
    onSettingsChange(() => {
      useRead = { day: '', at: 0 }
      changed()
    })
  ]
  waitForMidnight()
}

export function stopHarness(): void {
  offs.forEach((off) => off())
  offs = []
  if (timers.save) save()
  for (const name of Object.keys(timers) as Array<keyof typeof timers>) {
    clearTimeout(timers[name])
    timers[name] = undefined
  }
}
