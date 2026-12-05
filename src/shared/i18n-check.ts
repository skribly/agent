/*
 * Checks a language file against the source and reads and writes the files a translator exchanges.
 *
 * The source is en.json: its keys are the Polish texts of the code, its values the English reference. A language
 * file maps the same keys to its own texts. checkTranslation reports every problem with the key it belongs to:
 * a key the source lacks (extra), a value that is not text, an empty value, placeholders {0} {1} that differ from
 * the key, and a plural entry that is not an ICU plural message or lacks a category the language needs. A missing
 * or empty key is a problem only for a complete file (a shipped language); a user language may be partial, since
 * English fills its gaps. Errors stop an import; warnings (an extra key) only drop that entry. The result also
 * gives the usable strings and the completeness of the file.
 *
 * Files exchanged with a translator: JSON, either the flat map of a shipped file or the template written by
 * languageTemplate ({ format, code, name, strings, english }), and gettext PO, where msgid is the Polish key,
 * msgstr the translation and an extracted comment ("#.") the English reference. A fuzzy PO entry counts as not
 * translated, the way gettext tools treat it.
 */
import { isPluralKey, parsePlural, requiredCategories } from './i18n-plural'

export const LANGUAGE_FILE_FORMAT = 'skribly-agent-language'

export type ProblemKind = 'format' | 'missing' | 'empty' | 'extra' | 'type' | 'placeholders' | 'plural'

export interface TranslationProblem {
  kind: ProblemKind
  severity: 'error' | 'warning'
  key?: string
  detail?: string
}

export interface TranslationCheck {
  problems: TranslationProblem[]
  total: number
  translated: number
  missing: string[]
  strings: Record<string, string>
}

const placeholders = (s: string): string => (s.match(/\{\d+\}/g) ?? []).toSorted().join(' ')

export function checkTranslation(
  source: Record<string, string>,
  input: unknown,
  lang: string,
  opts: { complete?: boolean } = {}
): TranslationCheck {
  const keys = Object.keys(source)
  const result: TranslationCheck = { problems: [], total: keys.length, translated: 0, missing: [], strings: {} }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    result.problems.push({ kind: 'format', severity: 'error', detail: 'not an object of texts' })
    result.missing = keys
    return result
  }
  const file = input as Record<string, unknown>
  const categories = requiredCategories(lang)
  for (const key of Object.keys(file)) {
    if (!(key in source)) result.problems.push({ kind: 'extra', severity: opts.complete ? 'error' : 'warning', key })
  }
  for (const key of keys) {
    const value = file[key]
    if (value === undefined || value === null) {
      result.missing.push(key)
      if (opts.complete) result.problems.push({ kind: 'missing', severity: 'error', key })
      continue
    }
    if (typeof value !== 'string') {
      result.missing.push(key)
      result.problems.push({ kind: 'type', severity: 'error', key, detail: typeof value })
      continue
    }
    if (!value.trim()) {
      result.missing.push(key)
      if (opts.complete) result.problems.push({ kind: 'empty', severity: 'error', key })
      continue
    }
    if (isPluralKey(key)) {
      const forms = parsePlural(value)
      if (!forms) {
        result.problems.push({ kind: 'plural', severity: 'error', key, detail: 'not an ICU plural message' })
        continue
      }
      const lacking = categories.filter((c) => !(c in forms))
      if (lacking.length) {
        result.problems.push({ kind: 'plural', severity: 'error', key, detail: `needs ${lacking.join(', ')}` })
        continue
      }
    } else if (placeholders(key) !== placeholders(value)) {
      result.problems.push({
        kind: 'placeholders',
        severity: 'error',
        key,
        detail: `${placeholders(value) || 'none'} instead of ${placeholders(key) || 'none'}`
      })
      continue
    }
    result.strings[key] = value
    result.translated++
  }
  return result
}

export const hasErrors = (check: TranslationCheck): boolean => check.problems.some((p) => p.severity === 'error')

export interface LanguageFile {
  code?: string
  name?: string
  strings: unknown
}

export function languageTemplate(
  source: Record<string, string>,
  code: string,
  name: string,
  existing: Record<string, string> = {}
): string {
  const strings = Object.fromEntries(Object.keys(source).map((k) => [k, existing[k] ?? '']))
  return `${JSON.stringify({ format: LANGUAGE_FILE_FORMAT, version: 1, code, name, strings, english: source }, null, 2)}\n`
}

const poQuote = (s: string): string =>
  `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`

export function languagePo(
  source: Record<string, string>,
  code: string,
  name: string,
  existing: Record<string, string> = {}
): string {
  const head = [
    'msgid ""',
    'msgstr ""',
    poQuote(`Language: ${code}\n`),
    poQuote(`X-Language-Name: ${name}\n`),
    poQuote('Content-Type: text/plain; charset=UTF-8\n'),
    poQuote('X-Generator: Skribly Agent\n'),
    ''
  ]
  const body = Object.keys(source).flatMap((key) => [
    `#. ${source[key].replace(/\n/g, ' ')}`,
    `msgid ${poQuote(key)}`,
    `msgstr ${poQuote(existing[key] ?? '')}`,
    ''
  ])
  return [...head, ...body].join('\n')
}

const poUnquote = (s: string): string => JSON.parse(s.replace(/\t/g, '\\t')) as string

export function parsePo(text: string): LanguageFile & { strings: Record<string, string> } {
  const strings: Record<string, string> = {}
  let code: string | undefined
  let name: string | undefined
  for (const block of text.replace(/\r\n/g, '\n').split(/\n\s*\n/)) {
    const lines = block.split('\n')
    const fuzzy = lines.some((l) => /^#,.*\bfuzzy\b/.test(l))
    let field: 'msgid' | 'msgstr' | undefined
    const parts: Record<'msgid' | 'msgstr', string[]> = { msgid: [], msgstr: [] }
    for (const raw of lines) {
      const line = raw.trim()
      if (!line || line.startsWith('#')) continue
      const start = /^(msgid|msgstr)\s+(".*")$/.exec(line)
      if (start) {
        field = start[1] as 'msgid' | 'msgstr'
        parts[field].push(start[2])
      } else if (field && /^".*"$/.test(line)) parts[field].push(line)
      else if (/^msg(ctxt|id_plural|str\[)/.test(line)) throw new Error(`unsupported PO line: ${line}`)
      else throw new Error(`not a PO line: ${line}`)
    }
    if (!field) continue
    const id = parts.msgid.map(poUnquote).join('')
    const str = parts.msgstr.map(poUnquote).join('')
    if (!id) {
      code = /^Language:\s*(\S+)/m.exec(str)?.[1]
      name = /^X-Language-Name:\s*(.+)$/m.exec(str)?.[1]?.trim()
      continue
    }
    if (!fuzzy && str) strings[id] = str
  }
  return { code, name, strings }
}

export function parseLanguageFile(text: string, fileName = ''): LanguageFile {
  const trimmed = text.replace(/^﻿/, '').trim()
  if (/\.po$/i.test(fileName) || /^(#.*\n)*\s*msgid\s/m.test(trimmed.slice(0, 2000))) return parsePo(trimmed)
  let data: unknown
  try {
    data = JSON.parse(trimmed)
  } catch (e) {
    throw new Error(`not valid JSON: ${(e as Error).message}`, { cause: e })
  }
  if (data && typeof data === 'object' && !Array.isArray(data) && 'strings' in data) {
    const wrapped = data as { code?: unknown; name?: unknown; strings: unknown }
    return {
      code: typeof wrapped.code === 'string' ? wrapped.code : undefined,
      name: typeof wrapped.name === 'string' ? wrapped.name : undefined,
      strings: wrapped.strings
    }
  }
  return { strings: data }
}
