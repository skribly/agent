/*
 * Reads a CSV or TSV text into rows for the preview of an attached file. The separator (comma, semicolon, tab or bar) is
 * the one that splits the first line most often outside quotes. A quoted cell can hold the separator, a line break and a
 * doubled quote. The first line is the head. Only the first rows and columns are kept, so a large file does not slow
 * the window down, and the number of all of them is given. A row can have fewer cells than the widest one.
 */

export const TABLE_ROWS_SHOWN = 500
export const TABLE_COLUMNS_SHOWN = 50

const SEPARATORS = [',', ';', '\t', '|']

export interface CsvRow {
  at: number
  cells: string[]
}

export interface CsvTable {
  columns: number[]
  head: string[]
  rows: CsvRow[]
  allRows: number
  allColumns: number
}

function firstLine(text: string): string {
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') quoted = !quoted
    else if (!quoted && (text[i] === '\n' || text[i] === '\r')) return text.slice(0, i)
  }
  return text
}

export function csvSeparator(text: string): string {
  const bare = firstLine(text).replace(/"(?:[^"]|"")*"/g, '')
  const counts = SEPARATORS.map((separator) => bare.split(separator).length - 1)
  return SEPARATORS[counts.indexOf(Math.max(...counts))]
}

export function csvTable(text: string): CsvTable {
  const source = text.replace(/^\uFEFF/, '')
  const separator = csvSeparator(source)
  const kept: CsvRow[] = []
  let total = 0
  let widest = 0
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endCell = (): void => {
    row.push(cell)
    cell = ''
  }
  const endRow = (): void => {
    endCell()
    if (row.length > 1 || row[0] !== '') {
      if (total <= TABLE_ROWS_SHOWN) kept.push({ at: total, cells: row.slice(0, TABLE_COLUMNS_SHOWN) })
      total++
      widest = Math.max(widest, row.length)
    }
    row = []
  }
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (quoted) {
      if (char !== '"') cell += char
      else if (source[i + 1] === '"') cell += source[++i]
      else quoted = false
    } else if (char === '"' && cell === '') quoted = true
    else if (char === separator) endCell()
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++
      endRow()
    } else cell += char
  }
  endRow()
  const [first, ...rows] = kept
  return {
    columns: Array.from({ length: Math.min(widest, TABLE_COLUMNS_SHOWN) }, (_, column) => column),
    head: first?.cells ?? [],
    rows,
    allRows: Math.max(0, total - 1),
    allColumns: widest
  }
}
