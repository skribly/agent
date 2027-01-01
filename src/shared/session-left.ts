/*
 * Pure rules for reminding about an agent session that was left without a snooze, shared by the renderer and tests.
 *
 * A session is left when nothing happened in it for the chosen number of days: no turn, no question and no typed text,
 * the same activity that settles a session (session-settle.ts). A session that waits for an answer counts too, because
 * a question nobody came back to is the easiest one to forget. A session that works, a pinned, snoozed, settled or
 * hidden one and a plain terminal are left alone, and so is a session whose result was not seen yet: it already waits in
 * the inbox with a number. A session without a known activity is never reported. The list starts with the session left
 * for the longest time.
 *
 * leftNews tells which sessions of the list were not announced yet. A session is announced once, and again only after
 * somebody came back to it and left it again, or after its snooze ended.
 */
import type { SessionPark, SessionParks } from './session-park'
import { canSettle, inactiveFor, SETTLE_DAYS } from './session-settle'
import type { TerminalInfo } from './types'

export const DEFAULT_REMIND_DAYS = 3

export type LeftCandidate = Pick<TerminalInfo, 'id' | 'status' | 'kind' | 'agent' | 'hidden'>

export interface LeftSession {
  id: string
  since: number
}

export interface LeftRules {
  days: number
  now: number
  parks: SessionParks
  activity: Readonly<Record<string, number>>
  unseen?: ReadonlySet<string>
}

export const normalizeRemindDays = (value: unknown): number =>
  SETTLE_DAYS.includes(value as (typeof SETTLE_DAYS)[number]) ? (value as number) : DEFAULT_REMIND_DAYS

export const canBeLeft = (session: LeftCandidate, park: SessionPark | undefined, now: number): boolean =>
  canSettle(session.status === 'blocked' ? { ...session, status: 'idle' } : session, park, now)

export function leftSessions(sessions: readonly LeftCandidate[], rules: LeftRules): LeftSession[] {
  const { days, now, parks, activity, unseen } = rules
  return sessions
    .flatMap((session) => {
      const at = activity[session.id]
      if (at === undefined || unseen?.has(session.id) || !inactiveFor({ at }, days, now)) return []
      return canBeLeft(session, parks[session.id], now) ? [{ id: session.id, since: at }] : []
    })
    .toSorted((a, b) => a.since - b.since || a.id.localeCompare(b.id))
}

const leftSince = (session: LeftSession, park: SessionPark | undefined): number =>
  Math.max(session.since, typeof park?.snoozeUntil === 'number' ? park.snoozeUntil : 0)

export function leftNews(
  left: readonly LeftSession[],
  parks: SessionParks,
  told: Readonly<Record<string, number>>
): { news: string[]; told: Record<string, number> } {
  const since = left.map((session) => [session.id, leftSince(session, parks[session.id])] as const)
  return {
    news: since.flatMap(([id, at]) => (told[id] === at ? [] : [id])),
    told: Object.fromEntries(since)
  }
}

export const laterActivity = (
  known: Readonly<Record<string, number>>,
  next: Readonly<Record<string, number>>
): Record<string, number> => ({
  ...known,
  ...Object.fromEntries(Object.entries(next).map(([id, at]) => [id, Math.max(at, known[id] ?? 0)]))
})
