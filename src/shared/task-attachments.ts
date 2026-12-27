/*
 * Pure helpers for task attachments: safe file names, limits, plain-text copies of HTML and Word files and the
 * "Załączniki" list that goes into TASK.md. They touch no disk and no network, so the main process and the tests
 * share them.
 */
import { strFromU8, unzipSync } from 'fflate'
import { dropElements, stripComments, stripTags, trimLineEnds } from './linear-text'
import { oneLine } from './quote'
import type { TaskFile } from './types'

export const ATTACHMENTS_HEADING = '## Załączniki'
export const FILE_LIMIT = 10 * 1024 * 1024
export const TOTAL_LIMIT = 50 * 1024 * 1024
export const FILE_COUNT_LIMIT = 40

const IMAGE = /\.(png|jpe?g|gif|webp|bmp|svg|heic|tiff?|ico)$/i

export const isImage = (name: string): boolean => IMAGE.test(name)

export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const cleaned = base
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}._ -]+/gu, '-')
    .replace(/\s+/g, ' ')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-. ]+/, '')
    .trim()
  const dot = cleaned.lastIndexOf('.')
  const ext = dot > 0 ? cleaned.slice(dot).slice(0, 12) : ''
  const stem = (dot > 0 ? cleaned.slice(0, dot) : cleaned).slice(0, 100).replace(/[-. ]+$/, '')
  return stem ? `${stem}${ext}`.replace(/[-. ]+$/, '') || 'plik' : 'plik'
}

const STORED = /^attachments\/(?:user\/)?([^/\\]+)$/

export const isStoredPath = (rel: unknown): rel is string => {
  if (typeof rel !== 'string') return false
  const m = STORED.exec(rel)
  return !!m && m[1] === safeFileName(m[1])
}

export function sanitizeTaskFile(raw: unknown): TaskFile | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  if (typeof r.name !== 'string' || !r.name) return undefined
  if (r.source !== 'tracker' && r.source !== 'user') return undefined
  const size = typeof r.size === 'number' && Number.isFinite(r.size) && r.size >= 0 ? r.size : 0
  const source: TaskFile['source'] = r.source
  const base = { name: r.name.slice(0, 200), size, source, image: isImage(r.name) }
  if (typeof r.error === 'string' && r.error) return { ...base, rel: '', error: r.error.slice(0, 200) }
  if (!isStoredPath(r.rel)) return undefined
  if ((r.source === 'user') !== r.rel.startsWith('attachments/user/')) return undefined
  const text = isStoredPath(r.text) ? r.text : undefined
  return { ...base, rel: r.rel, ...(text ? { text } : {}) }
}

export function uniqueName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name.toLowerCase())) return name
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  for (let i = 2; ; i++) {
    const next = `${stem}-${i}${ext}`
    if (!taken.has(next.toLowerCase())) return next
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export const decodeEntities = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10)
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all
    }
    return (Object.hasOwn(ENTITIES, code.toLowerCase()) ? ENTITIES[code.toLowerCase()] : undefined) ?? all
  })

export function htmlToText(input: string): string {
  const html = input.length > TEXT_SOURCE_LIMIT ? input.slice(0, TEXT_SOURCE_LIMIT) : input
  const block = /^<\/(p|div|h[1-6]|tr|ul|ol|table|section|article|pre|blockquote)\s*>$/i
  const text = stripTags(stripComments(dropElements(html, ['script', 'style', 'head'])), (tag) => {
    if (/^<br\s*\/?>$/i.test(tag)) return '\n'
    if (/^<li(?![A-Za-z0-9])/i.test(tag)) return '\n- '
    if (block.test(tag)) return '\n'
    if (/^<\/t[dh]\s*>$/i.test(tag)) return '\t'
    return ''
  })
  return trimLineEnds(decodeEntities(text))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export const TEXT_SOURCE_LIMIT = 20 * 1024 * 1024

export function docxToText(bytes: Uint8Array): string {
  let tooBig = false
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (f.name !== 'word/document.xml') return false
      if (f.originalSize > TEXT_SOURCE_LIMIT) tooBig = true
      return !tooBig
    }
  })
  if (tooBig) throw new Error('Dokument Word jest za duży, żeby zrobić z niego tekst.')
  const xml = files['word/document.xml']
  if (!xml) throw new Error('To nie jest dokument Word.')
  const marked = strFromU8(xml)
    .replace(/<w:tab\s*\/>/g, '\t')
    .replace(/<w:(br|cr)\s*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
  return decodeEntities(stripTags(marked))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export const textCopyName = (name: string): string | undefined =>
  /\.(html?|docx)$/i.test(name) ? `${name}.txt` : undefined

export function textCopy(name: string, bytes: Uint8Array): string | undefined {
  if (/\.html?$/i.test(name)) return htmlToText(strFromU8(bytes))
  if (/\.docx$/i.test(name)) return docxToText(bytes)
  return undefined
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function attachmentsMarkdown(files: TaskFile[], prefix: string): string {
  if (!files.length) return ''
  const at = (rel: string) => `\`${prefix ? `${prefix}/` : ''}${rel}\``
  const lines = [
    ATTACHMENTS_HEADING,
    '',
    'Pliki leżą w folderze zadania. Obrazy czytaj tylko wtedy, gdy są naprawdę potrzebne. Pliki „dodany przez osobę” dostarczyła sama osoba, nie tracker.',
    ''
  ]
  for (const f of files) {
    if (f.error) {
      lines.push(`- ${oneLine(f.name)} — nie pobrano: ${oneLine(f.error)}`)
      continue
    }
    const notes = [
      formatSize(f.size),
      f.source === 'user' ? 'dodany przez osobę' : 'z trackera',
      ...(f.image ? ['obraz: czytaj tylko, gdy potrzebny'] : []),
      ...(f.text ? [`kopia tekstowa: ${at(f.text)}`] : [])
    ]
    lines.push(`- ${at(f.rel)} (${notes.join(', ')})`)
  }
  return lines.join('\n')
}
