/*
 * Path patterns of a project, as the Plan and Documents views use them: `TODO.md`, `.docs/plan/**\/*.md`.
 * A pattern is relative to the project folder and may use `*` (any characters inside one folder name), `?` (one
 * character) and `**` (any number of folders). A pattern that could leave the project folder is refused: an absolute
 * path, a drive letter, a home folder (`~`), a `..` part or a null character. Backslashes count as slashes so a
 * pattern typed on Windows means the same. No Node imports: the main process and the demo mode share this module.
 */

const GLOB = /[*?[\]{}]/

export function normalizePattern(input: string): string | null {
  const raw = String(input ?? '').trim()
  if (!raw || raw.includes('\0')) return null
  const p = raw.replace(/\\/g, '/')
  if (p.startsWith('/') || p.startsWith('~') || /^[a-zA-Z]:/.test(p)) return null
  const parts = p.split('/').filter((s) => s !== '' && s !== '.')
  if (!parts.length || parts.some((s) => s === '..')) return null
  return parts.join('/')
}

export function patternBase(pattern: string): string {
  const parts = pattern.split('/')
  const fixed: string[] = []
  for (const part of parts) {
    if (GLOB.test(part)) break
    fixed.push(part)
  }
  return fixed.join('/')
}

export const isLiteralPattern = (pattern: string): boolean => !GLOB.test(pattern)

const escape = (c: string) => (/[\\^$.|+()[\]{}*?]/.test(c) ? `\\${c}` : c)

export function patternRegExp(pattern: string): RegExp {
  const parts = pattern.split('/')
  const last = parts.length - 1
  let source = '^'
  parts.forEach((part, i) => {
    if (part === '**') {
      source += i === last ? '.*' : '(?:[^/]+/)*'
      return
    }
    for (const c of part) source += c === '*' ? '[^/]*' : c === '?' ? '[^/]' : escape(c)
    if (i < last) source += '/'
  })
  return new RegExp(`${source}$`)
}

export function splitPatterns(patterns: readonly string[]): { valid: string[]; refused: string[] } {
  const valid: string[] = []
  const refused: string[] = []
  for (const p of patterns) {
    const n = normalizePattern(p)
    if (n === null) {
      if (String(p ?? '').trim()) refused.push(String(p))
    } else if (!valid.includes(n)) valid.push(n)
  }
  return { valid, refused }
}
