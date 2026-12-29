/*
 * Finds text in the lines of a terminal's scrollback, for the search in a terminal pane.
 *
 * The search ignores case and does not overlap matches. A match gives the line and the column range in the line, so
 * the pane can select it and scroll to it. Lines are the translated text of the buffer, so a column is a character
 * index; wide characters and lines that wrap are not adjusted.
 */

export interface TerminalMatch {
  line: number
  column: number
  length: number
}

export const TERMINAL_MATCH_LIMIT = 2000

const originalRange = (text: string): ((start: number, end: number) => [number, number]) => {
  const starts: number[] = []
  const ends: number[] = []
  let original = 0
  for (const char of text) {
    const size = char.toLowerCase().length
    for (let i = 0; i < size; i++) {
      starts.push(original)
      ends.push(original + char.length)
    }
    original += char.length
  }
  return (start, end) => [starts[start] ?? text.length, ends[end - 1] ?? text.length]
}
export function findTerminalMatches(lines: string[], query: string): TerminalMatch[] {
  const needle = query.toLowerCase()
  if (!needle) return []
  const found: TerminalMatch[] = []
  for (let line = 0; line < lines.length && found.length < TERMINAL_MATCH_LIMIT; line++) {
    const hay = lines[line].toLowerCase()
    let from = 0
    const range = lines[line].length === hay.length ? null : originalRange(lines[line])
    while (found.length < TERMINAL_MATCH_LIMIT) {
      const at = hay.indexOf(needle, from)
      if (at < 0) break
      if (range) {
        const [start, end] = range(at, at + needle.length)
        found.push({ line, column: start, length: end - start })
      } else {
        found.push({ line, column: at, length: needle.length })
      }
      from = at + needle.length
    }
  }
  return found
}

export function stepMatch(count: number, at: number, delta: 1 | -1): number {
  if (count <= 0) return -1
  if (at < 0) return delta === 1 ? 0 : count - 1
  return (at + delta + count) % count
}
