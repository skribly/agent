/*
 * Finding text in the messages of an open chat: where a query matches in one text, which match to show first and which
 * one comes next. Case is ignored, matches do not overlap, and the query is plain text, never a pattern.
 */
export const FIND_LIMIT = 2000

export interface TextMatch {
  start: number
  end: number
}

export function findText(text: string, query: string, limit = FIND_LIMIT): TextMatch[] {
  if (!query.trim() || limit <= 0) return []
  const plain = query.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')
  const out: TextMatch[] = []
  for (const m of text.matchAll(new RegExp(plain, 'giu'))) {
    out.push({ start: m.index, end: m.index + m[0].length })
    if (out.length >= limit) break
  }
  return out
}

export function firstMatch(tops: number[], viewTop: number): number {
  const below = tops.findIndex((top) => top >= viewTop)
  return below < 0 ? tops.length - 1 : below
}

export const nextMatch = (count: number, at: number, step: 1 | -1): number =>
  count ? (Math.max(at, step === 1 ? -1 : 0) + step + count) % count : -1
