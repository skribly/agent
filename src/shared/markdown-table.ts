/*
 * The Markdown tables of an agent's answer and the ways to copy one: the GFM pipe tables (a header row, a separator row
 * of one or more dashes with optional colons, then the body rows) found outside code fences, as tab-separated text for a
 * spreadsheet and as a plain HTML table for documents and mail. Escaped pipes stay in their cell, a short row is padded
 * to the header and cell text is escaped for HTML. Nothing here touches the DOM.
 */

export interface MarkdownTable {
  header: string[]
  rows: string[][]
}

const SEPARATOR = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/
const FENCE = /^\s*(```|~~~)/

const cells = (line: string): string[] => {
  const body = line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
  return body.split(/(?<!\\)\|/).map((c) => c.trim().replaceAll('\\|', '|'))
}

const isRow = (line: string): boolean => line.includes('|') && line.trim().length > 1

export function markdownTables(text: string): MarkdownTable[] {
  const lines = text.split('\n')
  const tables: MarkdownTable[] = []
  let fenced = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ''
    if (FENCE.test(line)) {
      fenced = !fenced
      continue
    }
    const next = lines[i + 1] ?? ''
    if (fenced || !isRow(line) || !SEPARATOR.test(next.trim())) continue
    const header = cells(line)
    if (cells(next).length !== header.length) continue
    const rows: string[][] = []
    let j = i + 2
    while (j < lines.length && isRow(lines[j] ?? '') && !FENCE.test(lines[j] ?? '')) {
      const row = cells(lines[j] ?? '').slice(0, header.length)
      rows.push([...row, ...Array.from({ length: header.length - row.length }, () => '')])
      j++
    }
    tables.push({ header, rows })
    i = j - 1
  }
  return tables
}

const tsvCell = (cell: string): string => cell.replace(/[\t\r\n]+/g, ' ')

export const tableAsText = (table: MarkdownTable): string =>
  [table.header, ...table.rows].map((row) => row.map(tsvCell).join('\t')).join('\n')

const escapeHtml = (cell: string): string =>
  cell.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

export const tableAsHtml = (table: MarkdownTable): string =>
  [
    '<table>',
    `<thead><tr>${table.header.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>`,
    `<tbody>${table.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>`,
    '</table>'
  ].join('')
