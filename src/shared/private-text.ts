/*
 * Finds what should not be seen on a shared screen in a piece of text: secrets (the patterns of additions.ts), e-mail
 * addresses, one-time codes on a line that speaks of a code, and the names of the person's accounts given by the caller.
 * Returns character ranges and changes nothing. rangesOfPieces reads a text made of neighbouring pieces both whole and
 * piece by piece: a key can be split by syntax colours, and two labels side by side are not one word. A git address such as `git@github.com` is not an e-mail address.
 *
 * A private key in PEM is hidden with its body: from BEGIN to END, and also when only a part of it is on the screen. A
 * BEGIN without its END takes the rows of the body under it, an END without its BEGIN the ones above it, and a body
 * without either is known by three full rows of base64, or by one long run of it when a terminal wrapped the rows.
 */
import { secretRanges } from './additions'

export type TextRange = [start: number, end: number]

const EMAIL = /(?<![\w.+-])(?!git@)[\w.+-]{1,64}@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,24}\b/gi
const CODE_LINE = /\b(?:code|codes|kod|kodu|codice|código|codigo)\b/i
const CODE = /\b(?=[A-Z0-9]*[A-Z0-9]-)[A-Z0-9]{4,5}-[A-Z0-9]{4,5}\b/g
const MIN_NAME = 3
const PEM_EDGE = /-----(BEGIN|END) (?:[A-Z0-9]{1,12} ){0,4}PRIVATE KEY(?: BLOCK)?-----/g
const PEM_MARGIN = /^\s*(?:\d{1,6}(?:\s*[:|│┃]|\s)\s*)?(?:(?:[>|│┃:]|-(?!-))\s*)?/
const PEM_BODY = /^[A-Za-z0-9+/]+={0,2}$/
const PEM_HEADER = /^[A-Za-z-]{3,30}: \S/
const PEM_ROW = 40
const PEM_RUN = /[A-Za-z0-9+/]{180,}={0,2}/g

export const nameMatcher = (names: readonly string[]): RegExp | undefined => {
  const list = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= MIN_NAME))]
    .toSorted((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return list.length ? new RegExp(`(?<![\\p{L}\\p{N}_])(?:${list.join('|')})(?![\\p{L}\\p{N}_])`, 'giu') : undefined
}

interface Row {
  line: number
  start: number
  end: number
  body: string
}

function rowsOf(text: string): Row[] {
  let at = 0
  return text.split('\n').map((line) => {
    const from = at
    const start = at + (PEM_MARGIN.exec(line)?.[0].length ?? 0)
    at += line.length + 1
    const body = text.slice(start, at - 1).replace(/[\s│┃|"'`]+$/, '')
    return { line: from, start, end: start + body.length, body }
  })
}

function rowAt(rows: readonly Row[], at: number): number {
  let [low, high] = [0, rows.length - 1]
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (rows[middle].line <= at) low = middle
    else high = middle - 1
  }
  return low
}

const isMixed = (body: string): boolean => /[a-z]/.test(body) && /[A-Z]/.test(body) && /\d/.test(body)
const isFull = ({ body }: Row): boolean => body.length >= PEM_ROW && PEM_BODY.test(body)

function bodyBelow(rows: readonly Row[], from: number): number {
  let last = from - 1
  for (let i = from; i < rows.length; i++) {
    const { body } = rows[i]
    if (isFull(rows[i]) || PEM_HEADER.test(body)) last = i
    else if (body) return PEM_BODY.test(body) ? i : last
  }
  return last
}

function bodyAbove(rows: readonly Row[], from: number): number {
  let first = from
  if (from > 0 && PEM_BODY.test(rows[from - 1].body)) first--
  while (first > 0 && isFull(rows[first - 1])) first--
  return first
}

function pemRanges(text: string): TextRange[] {
  const found: TextRange[] = []
  for (const run of text.matchAll(PEM_RUN))
    if (isMixed(run[0]) && /[^/]{40}/.test(run[0])) found.push([run.index, run.index + run[0].length])
  const rows = rowsOf(text)
  for (let i = 0; i < rows.length; i++) {
    let to = i
    while (to < rows.length && isFull(rows[to]) && rows[to].body.length >= 60 && isMixed(rows[to].body)) to++
    if (to - i >= 3) found.push([rows[i].start, rows[to - 1].end])
    i = to
  }
  let begin: RegExpExecArray | undefined
  const open = (edge: RegExpExecArray, limit: number): void => {
    const row = rowAt(rows, edge.index)
    const last = bodyBelow(rows, row + 1)
    found.push([edge.index, Math.min(limit, Math.max(rows[Math.max(row, last)].end, edge.index + edge[0].length))])
  }
  for (const edge of text.matchAll(PEM_EDGE)) {
    const end = edge.index + edge[0].length
    if (edge[1] === 'BEGIN') {
      if (begin) open(begin, edge.index)
      begin = edge
    } else if (begin) {
      found.push([begin.index, end])
      begin = undefined
    } else {
      const row = rowAt(rows, edge.index)
      const first = bodyAbove(rows, row)
      found.push([first < row ? rows[first].start : rows[row].start, end])
    }
  }
  if (begin) open(begin, text.length)
  return found
}

function merge(found: readonly TextRange[]): TextRange[] {
  const merged: TextRange[] = []
  for (const range of found.toSorted((a, b) => a[0] - b[0])) {
    const last = merged.at(-1)
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
    else merged.push([range[0], range[1]])
  }
  return merged
}

export function privateRanges(text: string, names?: RegExp): TextRange[] {
  if (text.length < MIN_NAME) return []
  const found: TextRange[] = [...secretRanges(text), ...pemRanges(text)]
  const add = (re: RegExp, source: string, offset = 0): void => {
    for (const m of source.matchAll(re)) found.push([offset + m.index, offset + m.index + m[0].length])
  }
  if (text.includes('@')) add(EMAIL, text)
  if (names) add(names, text)
  let at = 0
  for (const line of text.split('\n')) {
    if (CODE_LINE.test(line)) add(CODE, line, at)
    at += line.length + 1
  }
  return merge(found)
}

export function rangesOfPieces(text: string, starts: readonly number[], names?: RegExp): TextRange[] {
  const whole = privateRanges(text, names)
  if (starts.length < 2) return whole
  const own = starts.flatMap((start, i) =>
    privateRanges(text.slice(start, starts[i + 1]), names).map(([a, b]): TextRange => [start + a, start + b])
  )
  return merge([...whole, ...own])
}
