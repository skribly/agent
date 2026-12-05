/*
 * Pure helpers for the binding notes a person writes for the agent in a task: they live in STATE.md under one fixed
 * heading, and only the body of that section is ever read or replaced. Line endings of the file are kept.
 */

export const NOTES_HEADING = '## Notatki od osoby (wiążące)'
export const NOTES_RULE =
  '_Wiążące wymagania od osoby. Zacznij od miejsc, które wskazują. Nie skracaj, nie zmieniaj i nie usuwaj tej sekcji._'

const eolOf = (text: string): string => (text.includes('\r\n') ? '\r\n' : '\n')

const headingLine = (line: string, heading: string): boolean => line.trimEnd() === heading

const isSection = (line: string): boolean => line.startsWith('## ')

const sectionRange = (lines: string[], heading: string): [number, number] | null => {
  const start = lines.findIndex((l) => headingLine(l, heading))
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++)
    if (isSection(lines[i])) {
      end = i
      break
    }
  return [start, end]
}

export function readSection(text: string, heading: string): string | null {
  const lines = text.split(/\r?\n/)
  const range = sectionRange(lines, heading)
  if (!range) return null
  return lines
    .slice(range[0] + 1, range[1])
    .join('\n')
    .trim()
}

export function replaceSection(text: string, heading: string, body: string): string {
  const eol = eolOf(text)
  const lines = text.split(/\r?\n/)
  const range = sectionRange(lines, heading)
  const clean = body.trim()
  const block = clean ? [heading, '', ...clean.split(/\r?\n/), ''] : []
  if (range) {
    const [start, end] = range
    const before = lines.slice(0, start)
    const after = lines.slice(end)
    if (!clean)
      while (before.length && before[before.length - 1] === '' && (!after.length || after[0] === '')) before.pop()
    const joined = [...before, ...block, ...after]
    return joined.join(eol)
  }
  if (!clean) return text
  const first = lines.findIndex(isSection)
  const at = first < 0 ? lines.length : first
  const head = lines.slice(0, at)
  const rest = lines.slice(at)
  while (head.length && head[head.length - 1] === '') head.pop()
  return [...head, ...(head.length ? [''] : []), ...block, ...rest].join(eol)
}

export function notesBody(text: string): string {
  const body = readSection(text, NOTES_HEADING)
  if (!body) return ''
  const lines = body.split('\n')
  if (lines[0].trim() === NOTES_RULE) lines.shift()
  return lines.join('\n').trim()
}

export function writeNotes(text: string, notes: string): string {
  const demoted = notes
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.replace(/^#{1,2}(?=\s)/, '###'))
    .join('\n')
    .trim()
  return replaceSection(text, NOTES_HEADING, demoted ? `${NOTES_RULE}\n\n${demoted}` : '')
}
