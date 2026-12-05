/*
 * Notes on a diff: the type of one note, the checks that keep a stored note sane, the order the notes are read in
 * and the single message that carries them to an agent.
 *
 * A note says: in this file, on these lines of the new version (or of the old one for a deleted file), here is what
 * the reviewer wants. A binary file takes one note for the whole file and no lines. The message quotes every note
 * with its file, its line range and the lines themselves, so the agent can follow it top to bottom without the
 * diff. File names and quoted lines are written so that a space, a backtick, a newline or a control character in
 * them cannot break the layout of the message. This file imports nothing from Node or Electron.
 *
 * The order of the review is by file, then by line, then by the time the note was written. A path is made safe to put in
 * one line (control characters become visible escapes), and the quoted code uses a fence one backtick longer than the
 * longest run inside, so any text fits.
 */

export type NoteSide = 'new' | 'old'

export interface DiffNote {
  id: string
  file: string
  side: NoteSide
  start: number
  end: number
  quote: string
  text: string
  binary?: boolean
  deleted?: boolean
  staged?: boolean
  createdAt: string
}

export const NOTE_LIMITS = {
  notes: 200,
  text: 4000,
  quote: 4000,
  file: 1024
} as const

const isLine = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n < 10_000_000

export function sanitizeNote(raw: unknown, fallbackId: () => string, now: () => string): DiffNote | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  const file = typeof r.file === 'string' ? r.file.slice(0, NOTE_LIMITS.file) : ''
  const text = typeof r.text === 'string' ? r.text.trim().slice(0, NOTE_LIMITS.text) : ''
  if (!file || !text) return undefined
  const binary = r.binary === true
  const deleted = r.deleted === true
  const id = typeof r.id === 'string' && /^[\w-]{1,64}$/.test(r.id) ? r.id : fallbackId()
  const createdAt = typeof r.createdAt === 'string' && r.createdAt ? r.createdAt.slice(0, 40) : now()
  const base = {
    id,
    file,
    text,
    createdAt,
    ...(deleted ? { deleted: true } : {}),
    ...(r.staged === true ? { staged: true } : {})
  }
  if (binary) return { ...base, side: deleted ? 'old' : 'new', start: 0, end: 0, quote: '', binary: true }
  if (!isLine(r.start) || !isLine(r.end) || r.end < r.start) return undefined
  const quote = typeof r.quote === 'string' ? r.quote.replace(/\r\n?/g, '\n').slice(0, NOTE_LIMITS.quote) : ''
  return { ...base, side: deleted || r.side === 'old' ? 'old' : 'new', start: r.start, end: r.end, quote }
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export function sortNotes(notes: readonly DiffNote[]): DiffNote[] {
  return [...notes].toSorted(
    (a, b) =>
      compare(a.file, b.file) ||
      a.start - b.start ||
      a.end - b.end ||
      compare(a.createdAt, b.createdAt) ||
      compare(a.id, b.id)
  )
}

export const rangeLabel = (n: Pick<DiffNote, 'start' | 'end' | 'binary'>): string =>
  n.binary ? '' : n.start === n.end ? `${n.start}` : `${n.start}-${n.end}`

const escapeOf = (code: number) => `\\u${code.toString(16).padStart(4, '0')}`
const CONTROL = new RegExp(`[${escapeOf(0)}-${escapeOf(0x1f)}${escapeOf(0x7f)}]`, 'g')
const visible = (s: string) => s.replace(CONTROL, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)

export function codeSpan(s: string): string {
  const text = visible(s)
  const longest = Math.max(0, ...(text.match(/`+/g) || []).map((m) => m.length))
  const fence = '`'.repeat(longest + 1)
  const pad = text.startsWith('`') || text.endsWith('`') || text.startsWith(' ') || text.endsWith(' ') ? ' ' : ''
  return `${fence}${pad}${text}${pad}${fence}`
}

export function codeBlock(s: string): string {
  const longest = Math.max(2, ...(s.match(/`+/g) || []).map((m) => m.length))
  const fence = '`'.repeat(longest + 1)
  return `${fence}\n${s}\n${fence}`
}

const sides = (n: DiffNote) =>
  n.binary
    ? 'binary file'
    : n.deleted
      ? 'deleted file, lines of the old version'
      : n.side === 'old'
        ? 'lines of the old version, before your change'
        : ''

export function buildReviewMessage(notes: readonly DiffNote[]): string {
  const ordered = sortNotes(notes)
  if (!ordered.length) return ''
  const files = new Set(ordered.map((n) => n.file)).size
  const head = [
    `Review notes on your changes: ${ordered.length} ${ordered.length === 1 ? 'note' : 'notes'} in ${files} ${files === 1 ? 'file' : 'files'}.`,
    'Go through them in the order given, one at a time. Each note names a file and the lines it is about, quotes those lines and says what to do.',
    'Change only what a note asks for and say what you did for each note by its number.'
  ]
  const body = ordered.map((n, i) => {
    const where = n.binary
      ? `${codeSpan(n.file)} (binary file, no lines)`
      : `${codeSpan(n.file)} line${n.start === n.end ? '' : 's'} ${rangeLabel(n)}`
    const extra = !n.binary && sides(n) ? ` (${sides(n)})` : ''
    const parts = [`### Note ${i + 1} of ${ordered.length}: ${where}${extra}`]
    if (!n.binary && n.quote) parts.push(codeBlock(n.quote))
    parts.push(`Note: ${n.text.replace(/\r\n?/g, '\n').replace(/\n/g, '\n      ')}`)
    return parts.join('\n')
  })
  return [head.join('\n'), ...body].join('\n\n')
}
