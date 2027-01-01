/*
 * Pure rules for pinning and snoozing agent sessions, shared by the main process, the renderer and tests.
 *
 * A pinned session stays at the top of its list. A snoozed session is hidden from the attention inbox and from
 * "waiting for you" until a time (milliseconds since the epoch) or for good, and is sorted last in the full list so
 * parked work leaves the sessions that need the person. A settled session is finished work: it leaves the same lists
 * as a snoozed one, but for good and with its own mark, until the person reopens it; a snooze comes back by itself.
 * A session can also belong to one named group. The name is part of its record, so a group is simply every session with
 * that name, whatever project it works in: it needs no list of its own and ends with its last session.
 * A note says why something was done or what the session waits for; keys in it are masked before it is stored.
 * The place that a person gave a session by hand is in its record too (session-order.ts).
 * Stored records that are not well formed are dropped, so a damaged file cannot break the lists. An empty record is removed. Nothing here reads the clock except the helpers
 * that take `now` as an argument.
 */
import { hideKeys } from './secret-text'

export type SnoozeUntil = number | 'forever'

export interface SessionPark {
  pinned?: boolean
  snoozeUntil?: SnoozeUntil
  settledAt?: number
  group?: string
  label?: string
  note?: string
  order?: number
}

export interface SessionGroup<T> {
  name: string
  items: T[]
  pinned: boolean
  settled: boolean
}

export type SessionParks = Record<string, SessionPark>

export interface SessionParkPatch {
  pinned?: boolean
  snoozeUntil?: SnoozeUntil | null
  settledAt?: number | null
  group?: string | null
  label?: string | null
  note?: string | null
  order?: number | null
}

const GROUP_NAME_MAX = 60

export const SESSION_LABEL_MAX = 24

export const sessionLabel = (value: unknown): string | undefined =>
  typeof value === 'string'
    ? value.replace(/\s+/g, ' ').trim().slice(0, SESSION_LABEL_MAX).trim() || undefined
    : undefined

export const SESSION_NOTE_MAX = 500

export const sessionNote = (value: unknown): string | undefined =>
  typeof value === 'string'
    ? hideKeys(value.slice(0, SESSION_NOTE_MAX * 4))
        .replace(/\r\n?/g, '\n')
        .trim()
        .slice(0, SESSION_NOTE_MAX)
        .trim() || undefined
    : undefined

export const labelsInUse = (parks: SessionParks): string[] =>
  [...new Set(Object.values(parks).flatMap((p) => p.label ?? []))].toSorted((a, b) => a.localeCompare(b))

export const activeLabel = (parks: SessionParks, chosen: string): string =>
  labelsInUse(parks).includes(chosen) ? chosen : ''

export const groupName = (value: unknown): string | undefined =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, GROUP_NAME_MAX).trim() || undefined : undefined

export const isPinned = (park: SessionPark | undefined): boolean => Boolean(park?.pinned)

export function isSnoozed(park: SessionPark | undefined, now: number): boolean {
  const until = park?.snoozeUntil
  if (until === 'forever') return true
  return typeof until === 'number' && Number.isFinite(until) && until > now
}

const validTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0
const validPlace = (value: unknown): value is number => validTime(value) && Number.isInteger(value)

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

export function sessionGroups<T extends { id: string }>(items: readonly T[], parks: SessionParks): SessionGroup<T>[] {
  const byName = new Map<string, T[]>()
  for (const item of items) {
    const name = parks[item.id]?.group
    if (name) byName.set(name, [...(byName.get(name) ?? []), item])
  }
  return Array.from(byName, ([name, list]) => ({
    name,
    items: list,
    pinned: list.every((item) => isPinned(parks[item.id])),
    settled: list.every((item) => isSettled(parks[item.id]))
  })).toSorted(
    (a, b) =>
      Number(a.settled) - Number(b.settled) || Number(b.pinned) - Number(a.pinned) || a.name.localeCompare(b.name)
  )
}

export function compactPark(park: SessionPark): SessionPark | undefined {
  const next: SessionPark = {}
  if (park.pinned) next.pinned = true
  if (park.snoozeUntil === 'forever') next.snoozeUntil = 'forever'
  else if (typeof park.snoozeUntil === 'number' && Number.isFinite(park.snoozeUntil))
    next.snoozeUntil = park.snoozeUntil
  if (validTime(park.settledAt)) next.settledAt = park.settledAt
  const group = groupName(park.group)
  if (group) next.group = group
  const label = sessionLabel(park.label)
  if (label) next.label = label
  const note = sessionNote(park.note)
  if (note) next.note = note
  if (validPlace(park.order)) next.order = park.order
  return Object.keys(next).length ? next : undefined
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
  if (patch.order === null) delete merged.order
  else if (patch.order !== undefined) merged.order = patch.order
  if (patch.group === null) delete merged.group
  else if (patch.group !== undefined) merged.group = patch.group
  if (patch.label === null) delete merged.label
  else if (patch.label !== undefined) merged.label = patch.label
  if (patch.note === null) delete merged.note
  else if (patch.note !== undefined) merged.note = patch.note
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
      settledAt: validTime(rec.settledAt) ? rec.settledAt : undefined,
      group: groupName(rec.group),
      label: sessionLabel(rec.label),
      note: sessionNote(rec.note),
      order: validPlace(rec.order) ? rec.order : undefined
    })
    if (park) out[id] = park
  }
  return out
}

export const HOUR_MS = 60 * 60 * 1000

function morningIn(now: number, days: number, hour: number): number {
  const date = new Date(now)
  date.setDate(date.getDate() + days)
  date.setHours(hour, 0, 0, 0)
  return date.getTime()
}

export const tomorrowMorning = (now: number, hour = 9): number => morningIn(now, 1, hour)

export const nextWeekMorning = (now: number, hour = 9): number => morningIn(now, 7, hour)

export const hourFromNow = (now: number): number => now + HOUR_MS
