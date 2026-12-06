/*
 * Pure rules for pinning and snoozing agent sessions, shared by the main process, the renderer and tests.
 *
 * A pinned session stays at the top of its list. A snoozed session is hidden from the attention inbox and from
 * "waiting for you" until a time (milliseconds since the epoch) or for good, and is sorted last in the full list so
 * parked work leaves the sessions that need the person. A settled session is finished work: it leaves the same lists
 * as a snoozed one, but for good and with its own mark, until the person reopens it; a snooze comes back by itself.
 * Stored records that are not well formed are dropped, so a damaged file cannot break the lists. An empty record is removed. Nothing here reads the clock except the helpers
 * that take `now` as an argument.
 */

export type SnoozeUntil = number | 'forever'

export interface SessionPark {
  pinned?: boolean
  snoozeUntil?: SnoozeUntil
  settledAt?: number
}

export type SessionParks = Record<string, SessionPark>

export interface SessionParkPatch {
  pinned?: boolean
  snoozeUntil?: SnoozeUntil | null
  settledAt?: number | null
}

export const isPinned = (park: SessionPark | undefined): boolean => Boolean(park?.pinned)

export function isSnoozed(park: SessionPark | undefined, now: number): boolean {
  const until = park?.snoozeUntil
  if (until === 'forever') return true
  return typeof until === 'number' && Number.isFinite(until) && until > now
}

const validTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

export const isSettled = (park: SessionPark | undefined): boolean => validTime(park?.settledAt)

export const isAway = (park: SessionPark | undefined, now: number): boolean => isSettled(park) || isSnoozed(park, now)

export function hideSnoozed<T extends { id: string; seen: boolean }>(
  snapshot: { entries: T[]; count: number },
  parks: SessionParks,
  now: number
): { entries: T[]; count: number } {
  const entries = snapshot.entries.filter((entry) => !isAway(parks[entry.id], now))
  return { entries, count: entries.filter((entry) => !entry.seen).length }
}

export function compareParked<T extends { id: string }>(a: T, b: T, parks: SessionParks, now: number): number {
  const as = isAway(parks[a.id], now) ? 1 : 0
  const bs = isAway(parks[b.id], now) ? 1 : 0
  if (as !== bs) return as - bs
  const ap = isPinned(parks[a.id]) ? 0 : 1
  const bp = isPinned(parks[b.id]) ? 0 : 1
  return ap - bp
}

export function sortByParkThen<T extends { id: string }>(
  list: T[],
  parks: SessionParks,
  now: number,
  tie: (a: T, b: T) => number
): T[] {
  return [...list].toSorted((a, b) => compareParked(a, b, parks, now) || tie(a, b))
}

export function compactPark(park: SessionPark): SessionPark | undefined {
  const next: SessionPark = {}
  if (park.pinned) next.pinned = true
  if (park.snoozeUntil === 'forever') next.snoozeUntil = 'forever'
  else if (typeof park.snoozeUntil === 'number' && Number.isFinite(park.snoozeUntil))
    next.snoozeUntil = park.snoozeUntil
  if (validTime(park.settledAt)) next.settledAt = park.settledAt
  return next.pinned || next.snoozeUntil !== undefined || next.settledAt !== undefined ? next : undefined
}

export function patchPark(parks: SessionParks, id: string, patch: SessionParkPatch): SessionParks {
  const prev = parks[id] || {}
  const merged: SessionPark = { ...prev }
  if (patch.pinned === true) merged.pinned = true
  else if (patch.pinned === false) delete merged.pinned
  if (patch.snoozeUntil === null) delete merged.snoozeUntil
  else if (patch.snoozeUntil !== undefined) merged.snoozeUntil = patch.snoozeUntil
  if (patch.settledAt === null) delete merged.settledAt
  else if (patch.settledAt !== undefined) merged.settledAt = patch.settledAt
  const next = compactPark(merged)
  const out = { ...parks }
  if (next) out[id] = next
  else delete out[id]
  return out
}

export function sanitizeParks(raw: unknown): SessionParks {
  const out: SessionParks = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof id !== 'string' || !id || !value || typeof value !== 'object' || Array.isArray(value)) continue
    const rec = value as Partial<SessionPark>
    const park = compactPark({
      pinned: rec.pinned === true,
      snoozeUntil:
        rec.snoozeUntil === 'forever'
          ? 'forever'
          : typeof rec.snoozeUntil === 'number' && Number.isFinite(rec.snoozeUntil)
            ? rec.snoozeUntil
            : undefined,
      settledAt: validTime(rec.settledAt) ? rec.settledAt : undefined
    })
    if (park) out[id] = park
  }
  return out
}

export const HOUR_MS = 60 * 60 * 1000

export function tomorrowMorning(now: number, hour = 9): number {
  const date = new Date(now)
  date.setDate(date.getDate() + 1)
  date.setHours(hour, 0, 0, 0)
  return date.getTime()
}

export const hourFromNow = (now: number): number => now + HOUR_MS
