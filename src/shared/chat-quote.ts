/*
 * Pure helpers for quoting something in the next prompt: a span of an agent answer becomes a Markdown blockquote, and
 * lines of a file or of a diff become a code block under their path and line range. A quote of many lines is cut, and
 * says so, because the agent can read the rest from the file; a cut inside a word drops that word, so half a key never
 * stays where the key itself would be recognised. The comment after a quote is typed in the composer.
 */
import { codeBlock, codeSpan, rangeLabel } from './diff-notes'

export const QUOTE_LINES = 200
export const QUOTE_CHARS = 12_000

export interface CodeQuote {
  path: string
  start: number
  end: number
  code: string
  old?: boolean
  unsaved?: boolean
}

export function quoteCode({ path, start, end, code, old, unsaved }: CodeQuote): string {
  const lines = code.replace(/\r\n?/g, '\n').split('\n')
  if (!lines.some((line) => line.trim())) return ''
  const first = lines.slice(0, QUOTE_LINES).join('\n')
  const kept = (
    first.length > QUOTE_CHARS ? first.slice(0, QUOTE_CHARS).replace(/[\w.+/=-]{1,512}$/, '') : first
  ).trimEnd()
  const cut = kept.length < lines.join('\n').trimEnd().length
  const notes = [
    old ? 'the old version, before the change' : '',
    unsaved ? 'with changes that are not saved yet' : '',
    cut ? 'only the beginning is quoted' : ''
  ].filter(Boolean)
  const head = `${codeSpan(`${path}:${rangeLabel({ start, end })}`)}${notes.length ? ` (${notes.join('; ')})` : ''}`
  return `${head}\n${codeBlock(kept)}\n\n`
}

export function quoteBlock(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  while (lines.length && !lines[0].trim()) lines.shift()
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  if (!lines.length) return ''
  return `${lines.map((line) => `> ${line}`).join('\n')}\n\n`
}
