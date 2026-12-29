/*
 * Keeps the pin, snooze, settled, group and order records of agent sessions in the main process.
 *
 * The records are stored in session-park.json so they survive a restart. Every change is sent once as
 * the park:update event. Closing a session on purpose forgets its record; records of sessions that no longer exist
 * are dropped after a restart. Nothing here polls.
 */
import { emit } from '../bus'
import { readJson, writeJson } from '../store'
import { orderParks } from '@shared/session-order'
import { patchPark, sanitizeParks, type SessionParkPatch, type SessionParks } from '@shared/session-park'

const FILE = 'session-park'
const SAVE_MS = 500

let parks: SessionParks | undefined
let last = ''
let timer: NodeJS.Timeout | undefined

function current(): SessionParks {
  parks ??= sanitizeParks(readJson<Record<string, unknown>>(FILE, {}))
  return parks
}

export const listParks = (): SessionParks => current()

function flush(): void {
  clearTimeout(timer)
  timer = undefined
  try {
    writeJson(FILE, current())
  } catch {
    return
  }
}

function changed(): void {
  const next = current()
  const key = JSON.stringify(next)
  if (key === last) return
  last = key
  emit('park:update', next)
  clearTimeout(timer)
  timer = setTimeout(flush, SAVE_MS)
}

export function setPark(id: string, patch: SessionParkPatch): SessionParks {
  parks = patchPark(current(), id, patch)
  changed()
  return current()
}

export function orderSessions(ids: readonly string[]): SessionParks {
  parks = orderParks(current(), ids)
  changed()
  return current()
}

export function forgetPark(id: string): void {
  if (!current()[id]) return
  const next = { ...current() }
  delete next[id]
  parks = next
  changed()
}

export function pruneParks(live: Iterable<string>): void {
  const known = new Set(live)
  const next = { ...current() }
  let drop = false
  for (const id of Object.keys(next)) {
    if (known.has(id)) continue
    delete next[id]
    drop = true
  }
  if (!drop) return
  parks = next
  changed()
}

export function freezeParks(): void {
  if (timer) flush()
}
