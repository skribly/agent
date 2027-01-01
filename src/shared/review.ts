/*
 * The review page of the code view, without the screen: the shape of one changed file with its hunks, the parser that
 * turns the text of `git diff` into those hunks, the fingerprint of a file's diff, the reviewed marks that go with it
 * and the order the "next unreviewed file" key walks in. The scopes are the uncommitted changes, the merge request
 * (everything since the base branch), the last turn of an agent (since the snapshot taken when it started working) and
 * the range between two chosen points (compare-range.ts).
 *
 * A reviewed mark stores the fingerprint of the file's diff at the time it was set, so when the file changes again the
 * fingerprint differs and the mark counts for nothing (and is dropped the next time the page is read). The fingerprint is
 * a plain 53-bit string hash: it only has to tell two diffs apart, it is not a secret. This file imports nothing from
 * Node or Electron.
 */

import { fingerprint } from './hash'

export type ReviewScope = 'uncommitted' | 'merge-request' | 'turn' | 'range'

export const reviewScope = (value: unknown): ReviewScope =>
  value === 'merge-request' || value === 'turn' || value === 'range' ? value : 'uncommitted'

export type ReviewKind = 'added' | 'modified' | 'deleted' | 'renamed'

export interface ReviewLine {
  kind: 'context' | 'add' | 'del'
  oldNo?: number
  newNo?: number
  text: string
}

export interface ReviewHunk {
  header: string
  lines: ReviewLine[]
}

export interface ReviewFile {
  path: string
  oldPath?: string
  kind: ReviewKind
  binary?: boolean
  truncated?: boolean
  additions: number
  deletions: number
  hunks: ReviewHunk[]
  fingerprint: string
}

export interface ReviewData {
  scope: ReviewScope
  base?: string
  turnAt?: string
  files: ReviewFile[]
  reviewed: string[]
}

export const REVIEW_LIMITS = { files: 400, linesPerFile: 3000, fileBytes: 400_000 } as const

export function fingerprintOfFile(file: Omit<ReviewFile, 'fingerprint'>): string {
  const body = file.hunks
    .map((h) => [h.header, ...h.lines.map((l) => `${l.kind[0]}${l.text}`)].join('\n'))
    .join('\n@@\n')
  return fingerprint(
    [file.kind, file.oldPath || '', file.binary ? 'binary' : '', file.truncated ? 'cut' : '', body].join('\u0000')
  )
}

const unquote = (raw: string): string => {
  const s = raw.trim()
  if (!s.startsWith('"') || !s.endsWith('"') || s.length < 2) return s
  const bytes: number[] = []
  const inner = s.slice(1, -1)
  const escapes: Record<string, number> = { n: 10, t: 9, r: 13, '"': 34, '\\': 92 }
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (ch !== '\\') {
      bytes.push(...new TextEncoder().encode(ch))
      continue
    }
    const next = inner[i + 1]
    if (/[0-7]/.test(next || '')) {
      bytes.push(parseInt(inner.slice(i + 1, i + 4), 8))
      i += 3
    } else {
      bytes.push(escapes[next] ?? next.charCodeAt(0))
      i += 1
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

const stripPrefix = (p: string) => (p === '/dev/null' ? '' : p.replace(/^[ab]\//, ''))

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/

export function parseUnifiedDiff(text: string): Array<Omit<ReviewFile, 'fingerprint'>> {
  const out: Array<Omit<ReviewFile, 'fingerprint'>> = []
  let file: Omit<ReviewFile, 'fingerprint'> | undefined
  let hunk: ReviewHunk | undefined
  let oldNo = 0
  let newNo = 0
  let left = 0
  let right = 0
  let lines = 0
  let oldName = ''
  let newName = ''
  const finish = () => {
    if (!file) return
    if (!file.path) file.path = newName || oldName
    out.push(file)
    file = undefined
    hunk = undefined
  }
  for (const raw of text.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    if (line.startsWith('diff --git ')) {
      finish()
      const rest = line.slice(11)
      const same = /^"?a\/(.+?)"? "?b\/\1"?$/.exec(rest)
      const guess = same ? same[1] : ''
      file = { path: guess, kind: 'modified', additions: 0, deletions: 0, hunks: [] }
      oldName = ''
      newName = ''
      lines = 0
      continue
    }
    if (!file) continue
    if (hunk && left + right > 0 && (line[0] === ' ' || line[0] === '+' || line[0] === '-' || line === '')) {
      if (line === '' && left + right > 0 && left > 0 && right > 0) {
        hunk.lines.push({ kind: 'context', oldNo: oldNo++, newNo: newNo++, text: '' })
        left--
        right--
        continue
      }
      if (line === '') continue
      const sign = line[0]
      if (lines >= REVIEW_LIMITS.linesPerFile) {
        file.truncated = true
        if (sign === '+') right--
        else if (sign === '-') left--
        else {
          left--
          right--
        }
        continue
      }
      lines++
      if (sign === '+') {
        hunk.lines.push({ kind: 'add', newNo: newNo++, text: line.slice(1) })
        file.additions++
        right--
      } else if (sign === '-') {
        hunk.lines.push({ kind: 'del', oldNo: oldNo++, text: line.slice(1) })
        file.deletions++
        left--
      } else {
        hunk.lines.push({ kind: 'context', oldNo: oldNo++, newNo: newNo++, text: line.slice(1) })
        left--
        right--
      }
      continue
    }
    const m = HUNK.exec(line)
    if (m) {
      oldNo = Number(m[1])
      newNo = Number(m[3])
      left = m[2] === undefined ? 1 : Number(m[2])
      right = m[4] === undefined ? 1 : Number(m[4])
      hunk = { header: line, lines: [] }
      file.hunks.push(hunk)
      continue
    }
    if (line.startsWith('new file mode')) file.kind = 'added'
    else if (line.startsWith('deleted file mode')) file.kind = 'deleted'
    else if (line.startsWith('rename from ')) {
      file.kind = 'renamed'
      file.oldPath = unquote(line.slice(12))
    } else if (line.startsWith('rename to ')) file.path = unquote(line.slice(10))
    else if (line.startsWith('--- ')) oldName = stripPrefix(unquote(line.slice(4)))
    else if (line.startsWith('+++ ')) {
      newName = stripPrefix(unquote(line.slice(4)))
      if (newName) file.path = newName
      else if (oldName) file.path = oldName
    } else if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) file.binary = true
  }
  finish()
  return out
}

export function withFingerprint(file: Omit<ReviewFile, 'fingerprint'>): ReviewFile {
  return { ...file, fingerprint: fingerprintOfFile(file) }
}

export function addedFile(path: string, content: string | null): ReviewFile {
  const binary = content === null || content.includes('\0')
  const all =
    content === null || binary || !content ? [] : content.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
  const shown = all.slice(0, REVIEW_LIMITS.linesPerFile)
  const base: Omit<ReviewFile, 'fingerprint'> = {
    path,
    kind: 'added',
    additions: shown.length,
    deletions: 0,
    hunks: shown.length
      ? [
          {
            header: `@@ -0,0 +1,${all.length} @@`,
            lines: shown.map((text, i) => ({ kind: 'add' as const, newNo: i + 1, text }))
          }
        ]
      : [],
    ...(binary ? { binary: true } : {}),
    ...(all.length > shown.length ? { truncated: true } : {})
  }
  return withFingerprint(base)
}

export type ReviewMarks = Record<string, string>

export const markKey = (scope: ReviewScope, path: string) => `${scope}\n${path}`

export function reviewedPaths(
  scope: ReviewScope,
  files: ReadonlyArray<Pick<ReviewFile, 'path' | 'fingerprint'>>,
  marks: ReviewMarks
): string[] {
  return files.filter((f) => marks[markKey(scope, f.path)] === f.fingerprint).map((f) => f.path)
}

export function pruneMarks(
  scope: ReviewScope,
  files: ReadonlyArray<Pick<ReviewFile, 'path' | 'fingerprint'>>,
  marks: ReviewMarks
): ReviewMarks {
  const keep = new Set(reviewedPaths(scope, files, marks).map((p) => markKey(scope, p)))
  const prefix = `${scope}\n`
  const out: ReviewMarks = {}
  for (const [key, value] of Object.entries(marks)) if (!key.startsWith(prefix) || keep.has(key)) out[key] = value
  return out
}

export function setMark(scope: ReviewScope, marks: ReviewMarks, path: string, print: string | null): ReviewMarks {
  const next = { ...marks }
  if (print) next[markKey(scope, path)] = print
  else delete next[markKey(scope, path)]
  return next
}

export function nextUnreviewed(
  files: ReadonlyArray<Pick<ReviewFile, 'path'>>,
  reviewed: ReadonlySet<string>,
  from?: string
): string | undefined {
  if (!files.length) return undefined
  const start = from ? files.findIndex((f) => f.path === from) : -1
  for (let step = 1; step <= files.length; step++) {
    const file = files[(start + step + files.length) % files.length]
    if (!reviewed.has(file.path)) return file.path
  }
  return undefined
}

export function sanitizeMarks(raw: unknown): ReviewMarks {
  const out: ReviewMarks = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && /^[0-9a-f]{1,32}$/.test(value) && key.length <= 1100) out[key] = value
  }
  return out
}

export interface ReviewSession {
  id: string
  cwd: string
  projectId?: string
  taskKey?: string
}

const reviewPath = (value: string): string => {
  const path = value.replace(/\\/g, '/')
  let end = path.length
  while (end > 0 && path[end - 1] === '/') end -= 1
  return path.slice(0, end)
}

const samePath = (a: string, b: string) => reviewPath(a) === reviewPath(b)

export function pickReviewSession<T extends ReviewSession>(
  sessions: readonly T[],
  project?: { id: string; path: string }
): T | undefined {
  if (!project) return sessions[0]
  const here = (s: T) => samePath(s.cwd, project.path)
  const mine = (s: T) => s.projectId === project.id
  return (
    sessions.find((s) => s.taskKey && here(s)) ||
    sessions.find((s) => s.taskKey && mine(s)) ||
    sessions.find(here) ||
    sessions.find(mine) ||
    sessions[0]
  )
}
