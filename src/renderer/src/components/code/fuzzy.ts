/*
 * Provides file tree flattening, query parsing, fuzzy scoring, and file ranking.
 * It is used by quick open to find and highlight relevant project paths.
 *
 * Scoring is like fzy and VS Code: contiguous hits and word starts (after /, -, _, . or a capital letter)
 * count more, and a hit in the file name alone beats one scattered over the path. It is dynamic programming,
 * O(n*m); positions are the indices of matched characters for highlighting, and the result is null when the
 * query characters do not occur in that order. Parsing turns file.ts:120 or file.ts:120:5 into a query and a
 * line (column). Ranking: file name over path, recently opened higher, and shorter paths win ties.
 */

import type { FileNode } from '@shared/types'

const GAP_LEADING = -0.005
const GAP_TRAILING = -0.005
const GAP_INNER = -0.01
const CONSECUTIVE = 1.0
const SLASH = 0.9
const WORD = 0.8
const CAPITAL = 0.7
const DOT = 0.6

export function flattenTree(nodes: FileNode[], out: string[] = []): string[] {
  for (const n of nodes) {
    if (n.dir) flattenTree(n.children || [], out)
    else out.push(n.path)
  }
  return out
}

export function parseQuery(raw: string): { query: string; line?: number; col?: number } {
  const text = raw.trim()
  const digitsBefore = (end: number): number => {
    let start = end
    while (start > 0 && text.charAt(start - 1) >= '0' && text.charAt(start - 1) <= '9') start -= 1
    return start < end && start > 0 && text[start - 1] === ':' ? start : -1
  }
  if (/[\r\n\u2028\u2029]/.test(text)) return { query: text }
  const last = digitsBefore(text.length)
  if (last < 0) return { query: text }
  const before = digitsBefore(last - 1)
  if (before >= 0)
    return {
      query: text.slice(0, before - 1).trim(),
      line: Number(text.slice(before, last - 1)),
      col: Number(text.slice(last))
    }
  return { query: text.slice(0, last - 1).trim(), line: Number(text.slice(last)) }
}

function bonuses(hay: string): Float64Array {
  const b = new Float64Array(hay.length)
  let prev = '/'
  for (let i = 0; i < hay.length; i++) {
    const c = hay[i]
    if (prev === '/' || prev === '\\') b[i] = SLASH
    else if (prev === '-' || prev === '_' || prev === ' ') b[i] = WORD
    else if (prev === '.') b[i] = DOT
    else if (prev >= 'a' && prev <= 'z' && c >= 'A' && c <= 'Z') b[i] = CAPITAL
    prev = c
  }
  return b
}

export function isSubsequence(hay: string, needle: string): boolean {
  let i = 0
  for (let j = 0; j < hay.length && i < needle.length; j++) if (hay[j] === needle[i]) i++
  return i === needle.length
}

export function fuzzyScore(
  hay: string,
  needle: string,
  withPositions = false
): { score: number; positions: number[] } | null {
  const n = needle.length
  const m = hay.length
  if (!n) return { score: 0, positions: [] }
  const lh = hay.toLowerCase()
  const ln = needle.toLowerCase()
  if (n > m || !isSubsequence(lh, ln)) return null
  if (n === m) return { score: 1000, positions: withPositions ? [...Array(n).keys()] : [] }
  if (m > 1024) return { score: -1, positions: [] }
  const bonus = bonuses(hay)
  const D: Float64Array[] = []
  const M: Float64Array[] = []
  for (let i = 0; i < n; i++) {
    const d = new Float64Array(m)
    const mm = new Float64Array(m)
    let prev = -Infinity
    const gap = i === n - 1 ? GAP_TRAILING : GAP_INNER
    for (let j = 0; j < m; j++) {
      if (ln[i] === lh[j]) {
        let score = -Infinity
        if (i === 0) score = j * GAP_LEADING + bonus[j]
        else if (j > 0) score = Math.max(M[i - 1][j - 1] + bonus[j], D[i - 1][j - 1] + CONSECUTIVE)
        d[j] = score
        mm[j] = prev = Math.max(score, prev + gap)
      } else {
        d[j] = -Infinity
        mm[j] = prev = prev + gap
      }
    }
    D.push(d)
    M.push(mm)
  }
  const score = M[n - 1][m - 1]
  if (!withPositions) return { score, positions: [] }
  const positions = Array.from<number>({ length: n })
  let matchRequired = false
  for (let i = n - 1, j = m - 1; i >= 0; i--) {
    for (; j >= 0; j--) {
      if (D[i][j] !== -Infinity && (matchRequired || D[i][j] === M[i][j])) {
        matchRequired = i > 0 && j > 0 && M[i][j] === D[i - 1][j - 1] + CONSECUTIVE
        positions[i] = j--
        break
      }
    }
  }
  return { score, positions }
}

export interface Ranked {
  path: string
  score: number
  positions: number[]
}

export function rankFiles(files: string[], rawQuery: string, recent: string[] = [], limit = 50): Ranked[] {
  const query = rawQuery.replace(/\s+/g, '')
  const recentRank = new Map(recent.map((p, i) => [p, i]))
  const recentBonus = (p: string) => {
    const i = recentRank.get(p)
    return i === undefined ? 0 : 3 * (1 - i / Math.max(recent.length, 1)) + 0.5
  }
  if (!query) {
    const seen = new Set<string>()
    const out: Ranked[] = []
    for (const p of recent) {
      if (files.includes(p) && !seen.has(p)) {
        seen.add(p)
        out.push({ path: p, score: 0, positions: [] })
      }
    }
    for (const p of files) {
      if (out.length >= limit) break
      if (!seen.has(p)) out.push({ path: p, score: 0, positions: [] })
    }
    return out.slice(0, limit)
  }
  const lq = query.toLowerCase()
  const scored: Array<{ path: string; score: number }> = []
  for (const p of files) {
    const lp = p.toLowerCase()
    if (!isSubsequence(lp, lq)) continue
    const slash = p.lastIndexOf('/')
    const base = p.slice(slash + 1)
    const lbase = lp.slice(slash + 1)
    let score: number
    const inBase = isSubsequence(lbase, lq) ? fuzzyScore(base, query) : null
    if (inBase) {
      score = inBase.score + 2
      if (lbase.startsWith(lq)) score += 2
      if (lbase === lq || lbase.split('.')[0] === lq) score += 3
    } else {
      const full = fuzzyScore(p, query)
      if (!full) continue
      score = full.score
    }
    score += recentBonus(p) - p.length * 0.002
    scored.push({ path: p, score })
  }
  scored.sort((a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path))
  return scored.slice(0, limit).map((s) => {
    const slash = s.path.lastIndexOf('/')
    const base = s.path.slice(slash + 1)
    const inBase = fuzzyScore(base, query, true)
    const positions = inBase
      ? inBase.positions.map((i) => i + slash + 1)
      : fuzzyScore(s.path, query, true)?.positions || []
    return { path: s.path, score: s.score, positions }
  })
}
