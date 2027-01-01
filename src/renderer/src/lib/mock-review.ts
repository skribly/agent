/*
 * The review page in demo mode: turns the changed files of a demo project into hunks with a small line diff and keeps
 * the reviewed marks in memory, through the same shared helpers the main process uses, so the browser demo behaves like
 * the app. Between two chosen points it shows a part of those files, the other way round when the range is backwards. It
 * is attached to mockApi in ./mock.
 */

import { parsePoint, type ReviewRange, type TurnPoint } from '@shared/compare-range'
import {
  pruneMarks,
  reviewedPaths,
  setMark,
  withFingerprint,
  type ReviewData,
  type ReviewFile,
  type ReviewHunk,
  type ReviewKind,
  type ReviewLine,
  type ReviewMarks,
  type ReviewScope
} from '@shared/review'

export interface MockChange {
  path: string
  kind: ReviewKind
  original: string
  modified: string
}

const CONTEXT = 3

function lineOps(a: string[], b: string[]): ReviewLine[] {
  const n = a.length
  const m = b.length
  const table: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
  const ops: ReviewLine[] = []
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) ops.push({ kind: 'context', oldNo: ++i, newNo: ++j, text: b[j - 1] })
    else if (j < m && (i === n || table[i][j + 1] >= table[i + 1][j]))
      ops.push({ kind: 'add', newNo: ++j, text: b[j - 1] })
    else ops.push({ kind: 'del', oldNo: ++i, text: a[i - 1] })
  }
  return ops
}

const split = (s: string) => (s ? s.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n') : [])

export function mockHunks(original: string, modified: string): ReviewHunk[] {
  const a = split(original)
  const b = split(modified)
  const ops =
    a.length * b.length > 250_000
      ? [
          ...a.map((text, i): ReviewLine => ({ kind: 'del', oldNo: i + 1, text })),
          ...b.map((text, i): ReviewLine => ({ kind: 'add', newNo: i + 1, text }))
        ]
      : lineOps(a, b)
  const changed = ops.flatMap((op, i) => (op.kind === 'context' ? [] : [i]))
  const hunks: ReviewHunk[] = []
  let at = 0
  while (at < changed.length) {
    let from = Math.max(0, changed[at] - CONTEXT)
    let to = Math.min(ops.length - 1, changed[at] + CONTEXT)
    while (at + 1 < changed.length && changed[at + 1] - CONTEXT <= to + 1) {
      at++
      to = Math.min(ops.length - 1, changed[at] + CONTEXT)
    }
    at++
    from = Math.max(0, from)
    const lines = ops.slice(from, to + 1)
    const old = lines.filter((l) => l.kind !== 'add')
    const next = lines.filter((l) => l.kind !== 'del')
    hunks.push({
      header: `@@ -${old[0]?.oldNo ?? 0},${old.length} +${next[0]?.newNo ?? 0},${next.length} @@`,
      lines
    })
  }
  return hunks
}

export function mockReviewFile(change: MockChange): ReviewFile {
  const hunks = mockHunks(change.original, change.modified)
  const lines = hunks.flatMap((h) => h.lines)
  return withFingerprint({
    path: change.path,
    kind: change.kind,
    additions: lines.filter((l) => l.kind === 'add').length,
    deletions: lines.filter((l) => l.kind === 'del').length,
    hunks
  })
}

const marks = new Map<string, ReviewMarks>()

const turnsAt = Date.now()
const minutesAgo = (minutes: number): string => new Date(turnsAt - minutes * 60_000).toISOString()
export const mockTurns = (): TurnPoint[] => [
  { at: minutesAgo(4), agent: 'claude', title: 'WEB-142 · claude' },
  { at: minutesAgo(21), agent: 'codex', title: '2047 · codex' },
  { at: minutesAgo(48), agent: 'claude', title: 'WEB-142 · claude' }
]

const TURNED: Record<ReviewKind, ReviewKind> = {
  added: 'deleted',
  deleted: 'added',
  modified: 'modified',
  renamed: 'renamed'
}

export function mockRangeChanges(changes: MockChange[], range?: ReviewRange): MockChange[] {
  const turns = mockTurns()
  const depth = (text: unknown): number => {
    const point = parsePoint(text)
    if (!point) throw new Error('Wybierz dwa punkty do porównania.')
    if (point.kind === 'now') return 0
    return point.kind === 'commit' ? changes.length : turns.findIndex((t) => t.at === point.at) + 1
  }
  const from = depth(range?.from)
  const to = depth(range?.to)
  if (from >= to) return changes.slice(to, from)
  return changes
    .slice(from, to)
    .map((c) => ({ path: c.path, kind: TURNED[c.kind], original: c.modified, modified: c.original }))
}

export function mockReviewData(
  projectId: string,
  scope: ReviewScope,
  changes: MockChange[],
  base?: string
): ReviewData {
  const files = changes.map(mockReviewFile)
  const kept = pruneMarks(scope, files, marks.get(projectId) || {})
  marks.set(projectId, kept)
  return { scope, ...(base ? { base } : {}), files, reviewed: reviewedPaths(scope, files, kept) }
}

export function mockReviewMark(projectId: string, scope: ReviewScope, file: string, print: string | null): void {
  marks.set(projectId, setMark(scope, marks.get(projectId) || {}, file, print))
}
