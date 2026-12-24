/*
 * Rules of the attention inbox, shared by the main process, the renderer and the demo.
 *
 * An agent session needs the person when it waits for an answer or a permission (blocked), when its process ended with
 * an error (failed) or when it finished and the person has not looked at the result yet (done). The state itself comes
 * from the terminal status the app already tracks; this module only turns status changes into one small mark per
 * session, orders the marks and counts them. Everything here is pure, so the order, the seen state and the count are
 * tested without Electron.
 * A mark holds when the session started to need the person (milliseconds since the epoch), the last line of meaning on
 * the screen at that moment (the question, the error or the result), and whether the person has seen it. A blocked
 * session stays listed after it is seen because it still waits for an answer, but it is not counted. Entries are
 * ordered newest first, equal moments by id. A restored session that is still starting says nothing about the earlier
 * mark. A seen mark can be put back to unseen by hand; a session that has no mark any more gets a new one as a result.
 * Stored marks that are not well formed are dropped, so a damaged file cannot break the inbox. For a question
 * the meaning line is the last line with a question mark, otherwise the last text line.
 */
import type { TerminalStatus } from './types'

export type AttentionReason = 'blocked' | 'failed' | 'done'

export interface AttentionMark {
  reason: AttentionReason
  since: number
  line: string
  seen: boolean
}

export type AttentionMarks = Record<string, AttentionMark>

export interface AttentionEntry extends AttentionMark {
  id: string
}

export interface AttentionSnapshot {
  entries: AttentionEntry[]
  count: number
}

export interface StatusChange {
  status: TerminalStatus
  exitCode?: number
  now: number
  line: string
  booting?: boolean
}

const REASONS: ReadonlySet<AttentionReason> = new Set(['blocked', 'failed', 'done'])
const LINE_LIMIT = 160

export const needsPerson = (mark: AttentionMark): boolean => mark.reason === 'blocked' || !mark.seen

export function nextMark(prev: AttentionMark | undefined, change: StatusChange): AttentionMark | undefined {
  const { status, now } = change
  const line = change.line.slice(0, LINE_LIMIT)
  if (status === 'working' || status === 'starting') return change.booting ? prev : undefined
  if (status === 'idle') return prev
  if (status === 'exited' && (change.exitCode ?? 0) === 0) return prev
  const reason: AttentionReason = status === 'blocked' ? 'blocked' : status === 'exited' ? 'failed' : 'done'
  if (prev && prev.reason === reason && !prev.seen) return { ...prev, line: line || prev.line }
  return { reason, since: now, line, seen: false }
}

export const seenMark = (prev: AttentionMark | undefined): AttentionMark | undefined =>
  prev && !prev.seen ? { ...prev, seen: true } : prev

export const unseenMark = (prev: AttentionMark | undefined, now: number, line: string): AttentionMark =>
  prev
    ? prev.seen
      ? { ...prev, seen: false }
      : prev
    : { reason: 'done', since: now, line: line.slice(0, LINE_LIMIT), seen: false }

export const orderEntries = (entries: AttentionEntry[]): AttentionEntry[] =>
  [...entries].toSorted((a, b) => b.since - a.since || a.id.localeCompare(b.id))

export function snapshotOf(marks: AttentionMarks): AttentionSnapshot {
  const entries = orderEntries(
    Object.entries(marks).flatMap(([id, mark]) => (needsPerson(mark) ? [Object.assign({ id }, mark)] : []))
  )
  return { entries, count: entries.filter((e) => !e.seen).length }
}

export function sanitizeMarks(raw: unknown): AttentionMarks {
  const out: AttentionMarks = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const m = value as Partial<AttentionMark> | null
    if (!m || typeof m !== 'object') continue
    if (
      !REASONS.has(m.reason as AttentionReason) ||
      typeof m.since !== 'number' ||
      !Number.isFinite(m.since) ||
      typeof m.seen !== 'boolean'
    )
      continue
    out[id] = {
      reason: m.reason as AttentionReason,
      since: m.since,
      line: typeof m.line === 'string' ? m.line.slice(0, LINE_LIMIT) : '',
      seen: m.seen
    }
  }
  return out
}

const LEAD = /^[\u25cf\u2022\u23fa\u273b\u23bf\u00b7*]\s+/
const BOX = /[─-╿▀-▟]/g
const CHROME = [
  /^[>$#%❯›»]\s*$/,
  /\? for shortcuts/i,
  /esc to interrupt/i,
  /shift\+tab/i,
  /ctrl\+[a-z] to /i,
  /press enter to/i,
  /^[\s⏵▶►>]+(accept|auto|plan|bypass)/i
]

export function meaningLine(lines: string[], reason?: AttentionReason): string {
  const text = lines
    .map((line) => line.replace(BOX, ' ').replace(/\s+/g, ' ').trim().replace(LEAD, ''))
    .filter((line) => /[\p{L}\p{N}]/u.test(line) && !CHROME.some((re) => re.test(line)))
  if (!text.length) return ''
  const tail = text.slice(-12)
  const question = reason === 'blocked' ? [...tail].toReversed().find((line) => /\?\s*$/.test(line)) : undefined
  return (question ?? text[text.length - 1]).slice(0, LINE_LIMIT)
}
