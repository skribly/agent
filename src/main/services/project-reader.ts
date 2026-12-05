/*
 * Read-only access to the text files of one project for the Plan and Documents views.
 * Every path is resolved inside the project folder and checked again after symbolic links are followed, so neither
 * `..`, an absolute path nor a link that points out of the folder reaches a file outside it. Folders are walked
 * without following links and without the usual build and dependency folders, with a cap on depth and on the
 * number of files. A text file is read whole up to a size cap and decoded as strict UTF-8. The stamp is a short hash
 * of the paths, sizes and modification times, so the interface can ask cheaply whether anything changed. Nothing
 * here writes a file.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isLiteralPattern, patternBase, patternRegExp, splitPatterns } from '@shared/path-pattern'
import { decodeUtf8 } from '@shared/plan'

const SKIP = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  '.next',
  '.nuxt',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  '.idea',
  '.cache'
])
const MAX_DEPTH = 16
const OUTSIDE = 'Ścieżka poza katalogiem projektu.'

const within = (base: string, full: string): boolean => {
  const rel = path.relative(base, full)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

export function resolveInside(root: string, rel: string): string {
  const raw = String(rel ?? '')
  if (!raw || raw.includes('\0')) throw new Error(OUTSIDE)
  const base = path.resolve(root)
  const full = path.resolve(base, raw.replace(/\\/g, '/'))
  if (!within(base, full) || full === base) throw new Error(OUTSIDE)
  let real: string
  try {
    real = fs.realpathSync(full)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return full
    throw error
  }
  if (!within(fs.realpathSync(base), real)) throw new Error(OUTSIDE)
  return full
}

export const toRel = (root: string, full: string): string =>
  path.relative(path.resolve(root), full).split(path.sep).join('/')

export function walk(root: string, dirRel: string, limit: number, accept: (rel: string) => boolean): string[] {
  const found: string[] = []
  let base: string
  try {
    base = dirRel ? resolveInside(root, dirRel) : path.resolve(root)
    if (!fs.statSync(base).isDirectory()) return found
  } catch {
    return found
  }
  const visit = (dir: string, depth: number) => {
    if (found.length >= limit || depth > MAX_DEPTH) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (found.length >= limit) return
      if (entry.isSymbolicLink() || SKIP.has(entry.name)) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) visit(full, depth + 1)
      else if (entry.isFile()) {
        const rel = toRel(root, full)
        if (accept(rel)) found.push(rel)
      }
    }
  }
  visit(base, 0)
  return found
}

export function isFileInside(root: string, rel: string): boolean {
  try {
    return fs.statSync(resolveInside(root, rel)).isFile()
  } catch {
    return false
  }
}

export function findFiles(
  root: string,
  patterns: readonly string[],
  limit: number
): { files: string[]; refused: string[]; truncated: boolean } {
  const { valid, refused } = splitPatterns(patterns)
  const files = new Set<string>()
  let truncated = false
  for (const pattern of valid) {
    if (files.size >= limit) {
      truncated = true
      break
    }
    if (isLiteralPattern(pattern)) {
      if (isFileInside(root, pattern)) files.add(pattern)
      continue
    }
    const re = patternRegExp(pattern)
    const room = limit - files.size
    const hits = walk(root, patternBase(pattern), room + 1, (rel) => re.test(rel))
    if (hits.length > room) truncated = true
    for (const rel of hits.slice(0, room)) files.add(rel)
  }
  return { files: [...files], refused, truncated }
}

export type ReadResult = { text: string } | { error: 'too-large' | 'encoding' | 'unreadable' }

export function readText(root: string, rel: string, maxBytes: number): ReadResult {
  try {
    const full = resolveInside(root, rel)
    const info = fs.statSync(full)
    if (!info.isFile()) return { error: 'unreadable' }
    if (info.size > maxBytes) return { error: 'too-large' }
    const text = decodeUtf8(fs.readFileSync(full))
    return text === null ? { error: 'encoding' } : { text }
  } catch (error) {
    if ((error as Error).message === OUTSIDE) throw error
    return { error: 'unreadable' }
  }
}

export function stampOf(root: string, files: readonly string[], extra = ''): string {
  const hash = crypto.createHash('sha1').update(extra)
  for (const rel of files) {
    try {
      const st = fs.statSync(resolveInside(root, rel))
      hash.update(`\n${rel}:${st.size}:${Math.round(st.mtimeMs)}`)
    } catch {
      hash.update(`\n${rel}:-`)
    }
  }
  return hash.digest('hex').slice(0, 16)
}
