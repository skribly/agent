/*
 * The documentation a project keeps beside its code, for the Documents view: the types of the index, the front
 * matter and title of a Markdown file, the fields of a decision record (number, title, status, date), the changelog
 * with its unreleased part moved first, the search over the listed files, and the rule for links inside a document.
 * A link resolves to an anchor in the same file, a file of the project (never above the project folder), an
 * `https:` address for the system browser, or nothing: every other scheme (`javascript:`, `data:`, `file:`, `http:`,
 * `mailto:`) is blocked, also when hidden by spaces, control characters or letter case. No Node imports: the main
 * process and the demo mode share this module.
 */

import { stripTags } from './linear-text'

export const MAX_DOC_BYTES = 2 * 1024 * 1024
export const MAX_DOC_FILES = 800
export const MAX_ASSET_BYTES = 5 * 1024 * 1024
export const DOC_EXT = /\.(md|markdown|mdown|mkd)$/i
export const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml'
}

export type DocKind = 'readme' | 'changelog' | 'doc' | 'adr'

export interface DocEntry {
  path: string
  title: string
  kind: DocKind
}

export interface DocNode {
  name: string
  path: string
  dir: boolean
  title?: string
  children?: DocNode[]
}

export interface DocTree {
  root: string
  nodes: DocNode[]
}

export interface AdrRecord {
  path: string
  number: string
  title: string
  status: string
  date: string
}

export interface DocsIndex {
  readme?: DocEntry
  changelog?: DocEntry
  trees: DocTree[]
  adrs: AdrRecord[]
  files: DocEntry[]
  truncated: boolean
  stamp: string
}

export interface DocFile {
  path: string
  text?: string
  error?: 'too-large' | 'encoding' | 'unreadable'
}

export interface DocHit {
  path: string
  title: string
  line: number
  snippet: string
  inTitle: boolean
}

export function frontMatter(text: string): { data: Record<string, string>; body: string; lines: number } {
  const lines = text.split(/\r\n|\n|\r/)
  if (lines[0]?.trim() !== '---') return { data: {}, body: text, lines: 0 }
  const end = lines.findIndex((l, i) => i > 0 && (l.trim() === '---' || l.trim() === '...'))
  if (end < 0 || end > 200) return { data: {}, body: text, lines: 0 }
  const data: Record<string, string> = {}
  for (const line of lines.slice(1, end)) {
    const m = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line)
    if (!m) continue
    const value = m[2].trim().replace(/^(["'])(.*)\1$/, '$2')
    if (value) data[m[1].toLowerCase()] = value
  }
  return { data, body: lines.slice(end + 1).join('\n'), lines: end + 1 }
}

const FENCE = /^\s*(`{3,}|~{3,})/

function headings(text: string): Array<{ level: number; title: string; line: number }> {
  const lines = text.split(/\r\n|\n|\r/)
  const out: Array<{ level: number; title: string; line: number }> = []
  let fence = ''
  lines.forEach((raw, i) => {
    const f = FENCE.exec(raw)
    if (f) {
      if (!fence) fence = f[1][0]
      else if (f[1][0] === fence) fence = ''
      return
    }
    if (fence) return
    const atx = atxHeading(raw, 1)
    if (atx) out.push({ level: atx.level, title: atx.title, line: i + 1 })
    else if (/^ {0,3}=+[ \t]*$/.test(raw) && lines[i - 1]?.trim() && !FENCE.test(lines[i - 1]))
      out.push({ level: 1, title: lines[i - 1].trim(), line: i })
  })
  return out
}

const blank = (c: string): boolean => c === ' ' || c === '\t'

function atxHeading(raw: string, from: number): { level: number; title: string } | null {
  const m = /^ {0,3}(#{1,6})[ \t]+(\S[\s\S]*|[ \t])$/.exec(raw)
  if (!m || m[1].length < from) return null
  const text = m[2]
  let end = text.length
  while (end > 1 && blank(text[end - 1])) end -= 1
  while (end > 1 && text[end - 1] === '#') end -= 1
  while (end > 1 && blank(text[end - 1])) end -= 1
  return { level: m[1].length, title: text.slice(0, end).trim() }
}

function withoutLinks(text: string): string {
  let out = ''
  let from = 0
  let close = -1
  for (let open = text.indexOf('[', from); open >= 0; open = text.indexOf('[', open + 1)) {
    if (close < open) close = text.indexOf(']', open + 1)
    if (close < 0) break
    if (text[close + 1] !== '(') continue
    const end = text.indexOf(')', close + 2)
    if (end < 0) break
    const start = open > from && text[open - 1] === '!' ? open - 1 : open
    out += text.slice(from, start) + text.slice(open + 1, close)
    from = end + 1
    open = end
  }
  return out + text.slice(from)
}

const plainTitle = (s: string) => stripTags(withoutLinks(s).replace(/[`*_]/g, ''), '', true).trim()

export const fileName = (path: string): string => path.split('/').pop() ?? path

export function docTitle(path: string, text: string): string {
  const { data, body } = frontMatter(text)
  if (data.title) return data.title
  const h1 = headings(body).find((h) => h.level === 1)
  if (h1) return plainTitle(h1.title) || fileName(path)
  return fileName(path)
}

function sectionText(body: string, name: RegExp): string {
  const lines = body.split(/\r\n|\n|\r/)
  const at = lines.findIndex((l) => {
    const m = atxHeading(l, 2)
    return Boolean(m && name.test(m.title))
  })
  if (at < 0) return ''
  for (const l of lines.slice(at + 1)) {
    if (/^ {0,3}#{1,6}[ \t]/.test(l)) break
    const t = plainTitle(l.replace(/^\s*[-*+]\s+/, ''))
    if (t) return t
  }
  return ''
}

const fieldLine = (body: string, name: string): string => {
  const re = new RegExp(`\\s*(?:[-*+]\\s+)?(?:\\*\\*)?${name}(?:\\*\\*)?\\s*:(?:\\*\\*)?\\s*(.+)$`, 'imy')
  for (let start = 0; start <= body.length;) {
    let at = start
    while (at < body.length && /\s/.test(body[at]) && body[at] !== '\n') at += 1
    if (at >= body.length || body[at] !== '\n') {
      re.lastIndex = start
      const hit = re.exec(body)
      if (hit) return plainTitle(hit[1])
    }
    const next = body.indexOf('\n', start)
    if (next < 0) break
    start = next + 1
  }
  return ''
}

export function adrRecord(path: string, text: string): AdrRecord {
  const { data, body } = frontMatter(text)
  const name = fileName(path)
  const fromName = /^(?:adr[-_ ]?)?(\d{1,5})(?=\D|$)/i.exec(name)?.[1] ?? ''
  const h1 = headings(body).find((h) => h.level === 1)
  let title = data.title || (h1 ? plainTitle(h1.title) : '')
  let number = data.number || data.id || data.adr || fromName
  const lead = /^(?:ADR[-\s]?)?(\d{1,5})\s*[:.\-–—)]\s*(.+)$/i.exec(title)
  if (lead) {
    number = number || lead[1]
    title = lead[2].trim()
  }
  if (!title)
    title = name
      .replace(DOC_EXT, '')
      .replace(/^(?:adr[-_ ]?)?\d+[-_ ]*/i, '')
      .replace(/[-_]+/g, ' ')
  const status = data.status || fieldLine(body, 'status') || sectionText(body, /^status$/i)
  const date = data.date || fieldLine(body, 'date') || fieldLine(body, 'data')
  return { path, number: number.replace(/^0+(?=\d)/, ''), title, status, date }
}

export function unreleasedFirst(text: string): string {
  const lines = text.split('\n')
  const marks = lines
    .map((l, i) => {
      const m = /^ {0,3}(#{1,6})[ \t]+(.*)$/.exec(l)
      return m ? { i, level: m[1].length, title: m[2] } : null
    })
    .filter((m): m is { i: number; level: number; title: string } => m !== null)
  const at = marks.findIndex((m) => /^\[?\s*unreleased\s*\]?(?:\s|$|[-–—:(])/i.test(m.title.trim()))
  if (at < 0) return text
  const head = marks[at]
  const first = marks.find((m) => m.level === head.level)
  if (!first || first.i === head.i) return text
  const next = marks.slice(at + 1).find((m) => m.level <= head.level)
  const end = next ? next.i : lines.length
  const section = lines.slice(head.i, end)
  const rest = [...lines.slice(0, head.i), ...lines.slice(end)]
  const insertAt = rest.indexOf(lines[first.i])
  if (section.length && section[section.length - 1].trim()) section.push('')
  return [...rest.slice(0, insertAt), ...section, ...rest.slice(insertAt)].join('\n')
}

export type DocLink =
  | { kind: 'anchor'; id: string }
  | { kind: 'file'; path: string; anchor: string }
  | { kind: 'external'; url: string }
  | { kind: 'blocked'; reason: 'scheme' | 'outside' | 'empty' }

const safeDecode = (s: string): string => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

export function dirName(path: string): string {
  const i = path.lastIndexOf('/')
  return i < 0 ? '' : path.slice(0, i)
}

export function joinInside(base: string, rel: string): string | null {
  const parts = base ? base.split('/') : []
  for (const part of rel.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (!parts.length) return null
      parts.pop()
    } else parts.push(part)
  }
  return parts.join('/')
}

const isInvisible = (code: number): boolean =>
  code <= 0x20 ||
  (code >= 0x7f && code <= 0x9f) ||
  code === 0xad ||
  (code >= 0x200b && code <= 0x200f) ||
  code === 0x2028 ||
  code === 0x2029 ||
  code === 0xfeff

export function resolveDocLink(from: string, href: string | null | undefined): DocLink {
  const raw = String(href ?? '')
  const compact = [...raw].filter((ch) => !isInvisible(ch.codePointAt(0) ?? 0)).join('')
  if (!compact) return { kind: 'blocked', reason: 'empty' }
  if (compact.startsWith('#')) return { kind: 'anchor', id: safeDecode(compact.slice(1)) }
  if (compact.startsWith('//') || compact.startsWith('\\\\')) return { kind: 'blocked', reason: 'scheme' }
  if (/^[a-z]:[\\/]/i.test(compact)) return { kind: 'blocked', reason: 'outside' }
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact)
  if (scheme) {
    if (scheme[1].toLowerCase() !== 'https') return { kind: 'blocked', reason: 'scheme' }
    try {
      const url = new URL(raw.trim())
      return url.protocol === 'https:' ? { kind: 'external', url: url.href } : { kind: 'blocked', reason: 'scheme' }
    } catch {
      return { kind: 'blocked', reason: 'scheme' }
    }
  }
  const [pathPart, ...hash] = raw.trim().split('#')
  const clean = safeDecode(pathPart.split('?')[0]).replace(/\\/g, '/')
  if (clean.includes('\0')) return { kind: 'blocked', reason: 'outside' }
  const path = clean.startsWith('/') ? joinInside('', clean) : joinInside(dirName(from), clean)
  if (path === null) return { kind: 'blocked', reason: 'outside' }
  if (!path)
    return hash.length ? { kind: 'anchor', id: safeDecode(hash.join('#')) } : { kind: 'blocked', reason: 'empty' }
  return { kind: 'file', path, anchor: safeDecode(hash.join('#')) }
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')
}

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
export function searchDocs(files: Array<{ path: string; title: string; text: string }>, query: string, limit = 200) {
  const q = query.trim().toLowerCase()
  if (!q) return [] as DocHit[]
  const hits: DocHit[] = []
  const titled: DocHit[] = []
  for (const f of files) {
    if (f.title.toLowerCase().includes(q) || f.path.toLowerCase().includes(q))
      titled.push({ path: f.path, title: f.title, line: 1, snippet: f.path, inTitle: true })
    let found = 0
    const lines = f.text.split(/\r\n|\n|\r/)
    for (let i = 0; i < lines.length && found < 3; i++) {
      const lower = lines[i].toLowerCase()
      const match = lower.indexOf(q)
      if (match < 0) continue
      found++
      const [at, end] =
        lines[i].length === lower.length ? [match, match + q.length] : originalRange(lines[i])(match, match + q.length)
      const start = Math.max(0, at - 60)
      const snippet = `${start ? '…' : ''}${lines[i].slice(start, end + 100).trim()}${end + 100 < lines[i].length ? '…' : ''}`
      hits.push({ path: f.path, title: f.title, line: i + 1, snippet, inTitle: false })
    }
  }
  return [...titled, ...hits].slice(0, limit)
}

export function docPrompt(path: string, title: string): string {
  return [
    `Dokument projektu: ${path}${title && title !== fileName(path) ? ` („${title}”)` : ''}.`,
    '',
    'Przeczytaj ten dokument i sprawdź, czy zgadza się z obecnym kodem. Wypisz rozbieżności z plikiem i linią, a poprawki zaproponuj, zanim cokolwiek zmienisz.'
  ].join('\n')
}
