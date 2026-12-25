/*
 * Pure rules for settling a finished session automatically, shared by the main process, Settings and tests.
 *
 * A session is due when it rests (ready, done or ended) and either saw no activity for the chosen number of days or its
 * pull request is merged. A session that works or waits for the person, a pinned or snoozed one, a hidden one and a
 * plain terminal are left alone. A merge counts once per commit, so a session the person opens again after its merge is
 * not settled a second time until its branch has a new merged commit. Nothing here reads the clock.
 */
import { isAway, isPinned, type SessionPark } from './session-park'
import type { TerminalInfo } from './types'

export const SETTLE_DAYS = [0, 1, 3, 7, 14, 30] as const
export const DAY_MS = 24 * 60 * 60 * 1000

export interface SessionActivity {
  at: number
  merged?: string
}

export type SessionActivities = Record<string, SessionActivity>

export interface MergedPull {
  state: string
  head: string
}

const RESTING = new Set<TerminalInfo['status']>(['idle', 'done', 'exited'])

export const normalizeSettleDays = (value: unknown): number =>
  SETTLE_DAYS.includes(value as (typeof SETTLE_DAYS)[number]) ? (value as number) : 0

export const canSettle = (
  t: Pick<TerminalInfo, 'status' | 'kind' | 'agent' | 'hidden'>,
  park: SessionPark | undefined,
  now: number
): boolean =>
  RESTING.has(t.status) &&
  !t.hidden &&
  (t.kind !== 'shell' || Boolean(t.agent)) &&
  !isPinned(park) &&
  !isAway(park, now)

export const inactiveFor = (activity: SessionActivity | undefined, days: number, now: number): boolean =>
  days > 0 && activity !== undefined && now - activity.at >= days * DAY_MS

export function sanitizeActivities(raw: unknown): SessionActivities {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).flatMap(([id, value]) => {
      const rec = value as Partial<SessionActivity> | null
      if (!rec || typeof rec.at !== 'number' || !Number.isFinite(rec.at) || rec.at <= 0) return []
      return [[id, { at: rec.at, ...(typeof rec.merged === 'string' && rec.merged ? { merged: rec.merged } : {}) }]]
    })
  )
}

export function parsePulls(raw: unknown): MergedPull[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((row: { state?: unknown; headRefOid?: unknown } | null) =>
    row &&
    typeof row.state === 'string' &&
    typeof row.headRefOid === 'string' &&
    /^[0-9a-f]{40,64}$/.test(row.headRefOid)
      ? [{ state: row.state.toUpperCase(), head: row.headRefOid }]
      : []
  )
}

export const mergedHeads = (pulls: readonly MergedPull[]): string[] =>
  pulls.some((p) => p.state === 'OPEN') ? [] : pulls.filter((p) => p.state === 'MERGED').map((p) => p.head)
