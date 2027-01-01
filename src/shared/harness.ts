/*
 * The day of the agents on this computer, counted per calendar day: the pure rules behind the status bar.
 *
 * A HarnessDay holds one day only. Marks of another day never add up with it: the first mark after midnight starts an
 * empty day, and the totals of a day that is not the asked one are zero. A session counts for the day on which it
 * finished a turn, failed or works now, so one that runs over midnight belongs to both days. A stored day that is
 * damaged reads as an empty one.
 *
 * paneMark turns the status changes the app already tracks into marks. A turn ends when a pane that worked, or waited
 * for an answer in the middle of a turn, is done or idle. An agent that only starts also prints for a moment, so a
 * pane that goes straight to idle needs MIN_TURN_MS of work to count. A pane that ends with an exit code other than
 * zero while it worked failed. dayBudget compares the use of the day with the daily budget from Settings, at the same
 * two thresholds as the notifications (80% and 100%); without a budget there is nothing to compare. isAgentPane says
 * which panes count: those that run an agent, over ACP too, but no plain shell and no hidden pane.
 */
import type { WaitingPipelineQuestion } from './pipeline-questions'
import type { TerminalInfo, TerminalStatus } from './types'

export const MIN_TURN_MS = 6000

export type HarnessMark = 'turn' | 'failed'

export interface HarnessTally {
  turns: number
  failed: number
}

export const isAgentPane = (pane: Pick<TerminalInfo, 'kind' | 'agent' | 'acp' | 'hidden'>): boolean =>
  !pane.hidden && (Boolean(pane.agent ?? pane.acp) || pane.kind !== 'shell')

export interface HarnessDay {
  day: string
  sessions: Record<string, HarnessTally>
}

export interface HarnessTotals extends HarnessTally {
  sessions: number
}

export interface HarnessUse {
  tokens: number
  usd: number
  unpriced: number
}

export interface HarnessState {
  day: string
  today: HarnessTotals
  chats: number
  runs: number
  questions: WaitingPipelineQuestion[]
  use?: HarnessUse
}

export interface PaneRun {
  status: TerminalStatus
  since: number
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

export const emptyDay = (day: string): HarnessDay => ({ day, sessions: {} })

const onDay = (kept: HarnessDay, day: string): HarnessDay => (kept.day === day ? kept : emptyDay(day))

export function markDay(kept: HarnessDay, day: string, id: string, mark: HarnessMark): HarnessDay {
  const { sessions } = onDay(kept, day)
  const had = sessions[id] ?? { turns: 0, failed: 0 }
  const tally = mark === 'turn' ? { ...had, turns: had.turns + 1 } : { ...had, failed: had.failed + 1 }
  return { day, sessions: { ...sessions, [id]: tally } }
}

export function dayTotals(kept: HarnessDay, day: string, working: readonly string[] = []): HarnessTotals {
  const { sessions } = onDay(kept, day)
  const tallies = Object.values(sessions)
  return {
    sessions: new Set([...Object.keys(sessions), ...working]).size,
    turns: tallies.reduce((sum, t) => sum + t.turns, 0),
    failed: tallies.reduce((sum, t) => sum + t.failed, 0)
  }
}

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0

export function sanitizeDay(raw: unknown): HarnessDay {
  const { day, sessions } = (raw && typeof raw === 'object' ? raw : {}) as Partial<HarnessDay>
  if (typeof day !== 'string' || !DAY.test(day)) return emptyDay('')
  if (!sessions || typeof sessions !== 'object' || Array.isArray(sessions)) return emptyDay(day)
  const kept = Object.entries(sessions).flatMap(([id, tally]) => {
    const turns = count(tally?.turns)
    const failed = count(tally?.failed)
    return turns || failed ? [[id, { turns, failed }] as const] : []
  })
  return { day, sessions: Object.fromEntries(kept) }
}

const inTurn = (status: TerminalStatus | undefined): boolean => status === 'working' || status === 'blocked'

export const nextPaneRun = (before: PaneRun | undefined, status: TerminalStatus, now: number): PaneRun => ({
  status,
  since: before && inTurn(before.status) && inTurn(status) ? before.since : now
})

export function paneMark(
  before: PaneRun | undefined,
  next: { status: TerminalStatus; exitCode?: number },
  now: number
): HarnessMark | undefined {
  if (!before) return undefined
  if (next.status === 'exited') {
    if (!inTurn(before.status) && before.status !== 'starting') return undefined
    if ((next.exitCode ?? 0) !== 0) return 'failed'
    return inTurn(before.status) ? 'turn' : undefined
  }
  if (!inTurn(before.status)) return undefined
  if (next.status === 'done') return 'turn'
  return next.status === 'idle' && now - before.since >= MIN_TURN_MS ? 'turn' : undefined
}

export interface DayBudget {
  share: number
  level: 'ok' | 'near' | 'over'
}

export function dayBudget(spent: number, daily: number): DayBudget | undefined {
  if (!(daily > 0)) return undefined
  const share = Math.max(0, spent) / daily
  return { share, level: share >= 1 ? 'over' : share >= 0.8 ? 'near' : 'ok' }
}
