/*
 * Finds private keys in PEM in a piece of text, as character ranges. pemBlocks goes by the BEGIN and END lines: a key
 * from BEGIN to END, a BEGIN without its END with the rows of the body under it, and an END without its BEGIN with the
 * rows above it. pemBodies knows a body without either line by three full rows of base64, or by one long run of it when
 * a terminal wrapped the rows; that can also be a certificate or an image, so it suits hiding, not a claim about a key.
 * Rows may carry a line number, a quote mark or the edge of a box before them. A row can hold many markers, so the rows
 * below a BEGIN are read only as far as the next marker, and the rows above an END once for all markers of its row.
 */
export type TextRange = [start: number, end: number]

const PEM_EDGE = /-----(BEGIN|END) (?:[A-Z0-9]{1,12} ){0,4}PRIVATE KEY(?: BLOCK)?-----/g
const PEM_MARGIN = /^\s*(?:\d{1,6}(?:\s*[:|│┃]|\s)\s*)?(?:(?:[>|│┃:]|-(?!-))\s*)?/
const PEM_BODY = /^[A-Za-z0-9+/]+={0,2}$/
const PEM_HEADER = /^[A-Za-z-]{3,30}: \S/
const PEM_TAIL = /[\s│┃|"'`]/
const PEM_ROW = 40
const PEM_RUN = /[A-Za-z0-9+/]{180,}={0,2}/g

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
    let end = at + line.length
    while (end > start && PEM_TAIL.test(text[end - 1])) end--
    at += line.length + 1
    return { line: from, start, end, body: text.slice(start, end) }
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

function bodyBelow(rows: readonly Row[], from: number, to: number): number {
  let last = from - 1
  for (let i = from; i <= to; i++) {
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

export function pemBodies(text: string): TextRange[] {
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
  return found
}

export function pemBlocks(text: string): TextRange[] {
  const found: TextRange[] = []
  const rows = rowsOf(text)
  let begin: RegExpExecArray | undefined
  let above = { row: -1, start: 0 }
  const open = (edge: RegExpExecArray, limit: number): void => {
    const row = rowAt(rows, edge.index)
    const last = bodyBelow(rows, row + 1, rowAt(rows, limit))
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
      if (above.row !== row) above = { row, start: rows[bodyAbove(rows, row)].start }
      found.push([above.start, end])
    }
  }
  if (begin) open(begin, text.length)
  return found
}
