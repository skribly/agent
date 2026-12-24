/*
 * Keeps the attention inbox of the main process: one small mark per agent session that needs the person.
 *
 * pty.ts reports every status change it already detects; the marks are derived from those changes by the pure rules in
 * @shared/attention and stored in attention.json, so the seen and unseen state survives a restart. Every change is sent
 * once as the attention:update event and to the listeners that show the count in the dock and the tray. Nothing here
 * polls and nothing detects state on its own.
 * A status change moves the mark, or removes it when the session works again; seeing a session marks it seen, and the
 * person can mark it unseen again;
 * closing a session on purpose forgets it; marks of sessions that no longer exist are dropped after a restart; at
 * quit the marks are written and closing the panes afterwards does not clear them; the stored count is announced once
 * the window and the tray exist.
 */
import { hideSnoozed } from '@shared/session-park'
import { listParks } from './session-park'
import { emit } from '../bus'
import { readJson, writeJson } from '../store'
import {
  nextMark,
  sanitizeMarks,
  seenMark,
  snapshotOf,
  unseenMark,
  type AttentionMark,
  type AttentionMarks,
  type AttentionSnapshot,
  type StatusChange
} from '@shared/attention'

const FILE = 'attention'
const SAVE_MS = 500

let marks: AttentionMarks | undefined
let last = ''
let frozen = false
let timer: NodeJS.Timeout | undefined
const listeners = new Set<(snapshot: AttentionSnapshot) => void>()

function current(): AttentionMarks {
  marks ??= sanitizeMarks(readJson<Record<string, unknown>>(FILE, {}))
  return marks
}

export const attentionSnapshot = (): AttentionSnapshot => hideSnoozed(snapshotOf(current()), listParks(), Date.now())

export function flushAttention(): void {
  clearTimeout(timer)
  timer = undefined
  try {
    writeJson(FILE, current())
  } catch {
    return
  }
}

function changed(): void {
  const snapshot = attentionSnapshot()
  const key = JSON.stringify(snapshot.entries)
  if (key === last) return
  last = key
  emit('attention:update', snapshot)
  listeners.forEach((listener) => listener(snapshot))
  clearTimeout(timer)
  timer = setTimeout(flushAttention, SAVE_MS)
}

function store(id: string, mark: AttentionMark | undefined): void {
  const all = current()
  if (mark) all[id] = mark
  else delete all[id]
  changed()
}

export function onAttention(listener: (snapshot: AttentionSnapshot) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function recordAttention(id: string, change: StatusChange): void {
  if (frozen) return
  const prev = current()[id]
  const next = nextMark(prev, change)
  if (next !== prev) store(id, next)
}

export function seenAttention(id: string): void {
  if (frozen) return
  const prev = current()[id]
  const next = seenMark(prev)
  if (next !== prev) store(id, next)
}

export function unseenAttention(id: string, line: string): void {
  if (frozen) return
  const prev = current()[id]
  const next = unseenMark(prev, Date.now(), line)
  if (next !== prev) store(id, next)
}

export function forgetAttention(id: string): void {
  if (frozen || !current()[id]) return
  store(id, undefined)
}

export function pruneAttention(live: Iterable<string>): void {
  if (frozen) return
  const keep = new Set(live)
  const all = current()
  let any = false
  for (const id of Object.keys(all)) {
    if (!keep.has(id)) {
      delete all[id]
      any = true
    }
  }
  if (any) changed()
}

export function freezeAttention(): void {
  if (frozen) return
  if (timer) flushAttention()
  frozen = true
}

export function announceAttention(): void {
  const snapshot = attentionSnapshot()
  last = JSON.stringify(snapshot.entries)
  listeners.forEach((listener) => listener(snapshot))
}
