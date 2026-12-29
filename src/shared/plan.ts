/*
 * The plan of a project as Markdown checkboxes: the parser of one file and the summary of the Plan view.
 * An item is a list entry that starts with `[ ]` (open) or `[x]` / `[X]` (done), in a bullet list (`-`, `*`, `+`) or
 * a numbered one (`1.`, `1)`), at any depth and inside a quote. Lines in a fenced code block, an indented code block,
 * an HTML comment or the front matter are not items, and neither are headings there. Each item belongs to the
 * nearest heading above it; a heading without items is left out of the summary. The view reads files only: nothing
 * here writes a file or ticks a box. A file is read as strict UTF-8, so a file in another encoding is reported, not
 * guessed. No Node imports: the main process and the demo mode share this module.
 */

import { cleanPromptText } from './prompt-text'

export const DEFAULT_PLAN_PATTERNS = ['TODO.md', '.docs/TODO.md', '.docs/plan/**/*.md', 'docs/plan/**/*.md']
export const MAX_PLAN_FILE_BYTES = 4 * 1024 * 1024
export const MAX_PLAN_FILES = 500
export const MAX_PLAN_ITEMS = 3000

export type PlanFileError = 'too-large' | 'encoding' | 'unreadable'

export interface PlanSection {
  title: string
  level: number
  line: number
  done: number
  open: number
}

export interface PlanItem {
  line: number
  text: string
  done: boolean
  depth: number
  heading: string
}

export interface ParsedPlan {
  sections: PlanSection[]
  items: PlanItem[]
  done: number
  open: number
}

export interface PlanFileSummary {
  path: string
  done: number
  open: number
  sections: PlanSection[]
  error?: PlanFileError
}

export interface PlanOpenItem {
  file: string
  line: number
  text: string
  depth: number
  heading: string
}

export interface PlanScan {
  patterns: string[]
  refused: string[]
  files: PlanFileSummary[]
  items: PlanOpenItem[]
  done: number
  open: number
  truncated: boolean
  stamp: string
}

const FENCE = /^\s*(`{3,}|~{3,})/
const readHeading = (line: string): [string, string, string] | null => {
  let at = 0
  while (at < 3 && line[at] === ' ') at += 1
  const start = at
  while (line[at] === '#') at += 1
  const level = at - start
  if (level < 1 || level > 6) return null
  const marks = line.slice(start, at)
  if (at === line.length) return [line, marks, '']
  if (line[at] !== ' ' && line[at] !== '\t') return null
  while (line[at] === ' ' || line[at] === '\t') at += 1
  let end = line.length
  while (end > at && (line[end - 1] === ' ' || line[end - 1] === '\t')) end -= 1
  const text = line.slice(at, end)
  if (/[\n\r\u2028\u2029]/.test(text)) return null
  return [line, marks, text]
}
const TASK = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])[ \t]+\[([ xX])\](?:[ \t]+(.*))?$/
const BULLET = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/
const QUOTE = /^ {0,3}>/

const width = (indent: string): number => {
  let n = 0
  for (const c of indent) n += c === '\t' ? 4 - (n % 4) : 1
  return n
}

const planHeading = (text: string): string => {
  let hashes = text.length
  while (hashes > 0 && text[hashes - 1] === '#') hashes -= 1
  let title = text
  if (hashes < text.length && hashes > 0 && (text[hashes - 1] === ' ' || text[hashes - 1] === '\t')) {
    let end = hashes
    while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '\t')) end -= 1
    title = text.slice(0, end)
  }
  return title.replace(/^#+$/, '').trim()
}

export function parsePlan(text: string): ParsedPlan {
  const lines = text.split(/\r\n|\n|\r/)
  const sections: PlanSection[] = []
  const items: PlanItem[] = []
  let current: PlanSection = { title: '', level: 0, line: 0, done: 0, open: 0 }
  const all: PlanSection[] = [current]
  let fence: { char: string; size: number } | null = null
  let comment = false
  let stack: number[] = []
  let blank = true
  let indented = false
  let start = 0

  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, i) => i > 0 && i < 200 && (l.trim() === '---' || l.trim() === '...'))
    if (end > 0) start = end + 1
  }

  for (let i = start; i < lines.length; i++) {
    const raw = lines[i]
    if (fence) {
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(raw)
      if (close && close[1][0] === fence.char && close[1].length >= fence.size) fence = null
      continue
    }
    if (comment) {
      if (raw.includes('-->')) comment = false
      continue
    }
    const open = FENCE.exec(raw)
    if (open) {
      fence = { char: open[1][0], size: open[1].length }
      continue
    }
    if (/^\s*<!--/.test(raw)) {
      if (!raw.includes('-->')) comment = true
      continue
    }
    const line = QUOTE.test(raw) ? raw.replace(/^(?: {0,3}>[ ]?)+/, '') : raw
    if (!line.trim()) {
      blank = true
      continue
    }
    const lead = width(/^[ \t]*/.exec(line)?.[0] ?? '')
    if (!stack.length && lead >= 4 && (blank || indented)) {
      indented = true
      blank = false
      continue
    }
    indented = false
    const heading = readHeading(line)
    if (heading) {
      const title = planHeading(heading[2] ?? '')
      current = { title, level: heading[1].length, line: i + 1, done: 0, open: 0 }
      all.push(current)
      stack = []
      blank = false
      continue
    }
    const bullet = BULLET.exec(line)
    if (bullet) {
      const indent = width(bullet[1])
      while (stack.length && stack[stack.length - 1] >= indent) stack.pop()
      const depth = stack.length
      stack.push(indent)
      blank = false
      const task = TASK.exec(line)
      const label = cleanPromptText(task?.[3] ?? '').trim()
      if (!task || !label) continue
      const done = task[2] !== ' '
      items.push({ line: i + 1, text: label, done, depth, heading: current.title })
      if (done) current.done++
      else current.open++
      continue
    }
    if (lead === 0 && blank) stack = []
    blank = false
  }

  for (const s of all) if (s.done + s.open > 0) sections.push(s)
  const done = items.filter((t) => t.done).length
  return { sections, items, done, open: items.length - done }
}

export function decodeUtf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

export interface PlanSource {
  path: string
  text?: string
  error?: PlanFileError
}

export function buildPlanScan(
  sources: PlanSource[],
  opts: { patterns: string[]; refused: string[]; stamp: string; truncated?: boolean }
): PlanScan {
  const files: PlanFileSummary[] = []
  const items: PlanOpenItem[] = []
  let done = 0
  let open = 0
  let truncated = Boolean(opts.truncated)
  for (const source of sources) {
    if (source.error || source.text === undefined) {
      files.push({ path: source.path, done: 0, open: 0, sections: [], error: source.error ?? 'unreadable' })
      continue
    }
    const parsed = parsePlan(source.text)
    if (!parsed.items.length) continue
    files.push({ path: source.path, done: parsed.done, open: parsed.open, sections: parsed.sections })
    done += parsed.done
    open += parsed.open
    for (const item of parsed.items) {
      if (item.done) continue
      if (items.length >= MAX_PLAN_ITEMS) {
        truncated = true
        break
      }
      items.push({ file: source.path, line: item.line, text: item.text, depth: item.depth, heading: item.heading })
    }
  }
  return { patterns: opts.patterns, refused: opts.refused, files, items, done, open, truncated, stamp: opts.stamp }
}

export const planPatternsOf = (config: { planPaths?: string[] } | undefined): string[] =>
  config?.planPaths?.length ? config.planPaths : DEFAULT_PLAN_PATTERNS

export function planPrompt(item: PlanOpenItem): string {
  return [
    `Zadanie z planu projektu: ${item.text}`,
    `Plik: ${item.file}:${item.line}${item.heading ? ` (sekcja „${item.heading}”)` : ''}`,
    '',
    'Przeczytaj ten fragment planu i pliki, których dotyczy, wykonaj zadanie i krótko opisz, co zmieniłeś. Nie zaznaczaj pola w pliku planu bez mojej zgody.'
  ].join('\n')
}
