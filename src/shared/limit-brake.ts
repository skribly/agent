/*
 * Pure rule for the automatic limit brake: decides when background work for Claude must wait because Claude's
 * subscription limit is running low, and names the holding window so the interface can explain why. No Node and no
 * Electron.
 *
 * - Holds at 80% or more of Claude's 5-hour window (`five_hour`) or 90% or more of the weekly window (`seven_day`).
 * - Only applies to the `claude` agent; any other agent never holds.
 * - Missing data, a stale record (judged both by its `stale` flag and by `at` against `STALE_AFTER` at `now`), or a
 *   window whose reset time has passed never holds.
 * - When both windows hold, returns the one that resets later, because automatic work cannot resume before then.
 * - Also defines the target shape for lifting the hold on a single waiting item (queue job, schedule or pipeline run).
 */
import { STALE_AFTER, type AgentLimits, type LimitWindow } from './plan-limits'

export const BRAKE_FIVE_HOUR = 80
export const BRAKE_SEVEN_DAY = 90

export const BRAKE_THRESHOLDS: Readonly<Record<LimitHoldWindow, number>> = {
  five_hour: BRAKE_FIVE_HOUR,
  seven_day: BRAKE_SEVEN_DAY
}

export type LimitHoldWindow = 'five_hour' | 'seven_day'

export interface LimitHold {
  window: LimitHoldWindow
  minutes: number
  usedPercent: number
  resetsAt?: number
}

export const BRAKE_KINDS = ['queue', 'schedule', 'pipeline'] as const
export type BrakeTargetKind = (typeof BRAKE_KINDS)[number]

export interface LimitBrakeTarget {
  kind: BrakeTargetKind
  id: string
}

const isHoldWindow = (id: string): id is LimitHoldWindow => id === 'five_hour' || id === 'seven_day'

function resetsLater(candidate: LimitWindow, current: LimitWindow): boolean {
  if (candidate.resetsAt !== undefined && current.resetsAt !== undefined) {
    if (candidate.resetsAt !== current.resetsAt) return candidate.resetsAt > current.resetsAt
    return candidate.minutes > current.minutes
  }
  if (candidate.resetsAt !== undefined) return true
  if (current.resetsAt !== undefined) return false
  return candidate.minutes > current.minutes
}

export function limitHold(limits: AgentLimits | undefined, now: number, agent = 'claude'): LimitHold | undefined {
  if (agent !== 'claude' || !limits || limits.agent !== 'claude') return undefined
  if (limits.stale || !Number.isFinite(limits.at) || !Number.isFinite(now) || now - limits.at > STALE_AFTER)
    return undefined
  let best: (LimitWindow & { id: LimitHoldWindow }) | undefined
  for (const w of limits.windows) {
    if (!isHoldWindow(w.id)) continue
    if (!Number.isFinite(w.usedPercent) || w.usedPercent < BRAKE_THRESHOLDS[w.id]) continue
    if (w.resetsAt !== undefined && (!Number.isFinite(w.resetsAt) || w.resetsAt <= now)) continue
    if (!best || resetsLater(w, best)) best = { ...w, id: w.id }
  }
  if (!best) return undefined
  return {
    window: best.id,
    minutes: best.minutes,
    usedPercent: best.usedPercent,
    ...(best.resetsAt !== undefined ? { resetsAt: best.resetsAt } : {})
  }
}
