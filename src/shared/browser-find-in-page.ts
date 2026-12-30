/*
 * Implements in-page text search matching and wrap-around match stepping for
 * the built-in browser find bar (`Ctrl/Cmd+F`).
 */

export interface FindMatchRange {
  start: number
  end: number
}

export interface FindInPageState {
  query: string
  caseSensitive: boolean
  matches: FindMatchRange[]
  activeIndex: number
}

export function findMatchesInText(text: string, query: string, caseSensitive = false): FindMatchRange[] {
  if (!query) return []
  const hay = caseSensitive ? text : text.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()
  const matches: FindMatchRange[] = []
  let from = 0

  while (from <= hay.length - needle.length) {
    const idx = hay.indexOf(needle, from)
    if (idx < 0) break
    matches.push({ start: idx, end: idx + needle.length })
    from = idx + needle.length
  }
  return matches
}

export function createFindInPageState(text: string, query: string, caseSensitive = false): FindInPageState {
  const matches = findMatchesInText(text, query, caseSensitive)
  return {
    query,
    caseSensitive,
    matches,
    activeIndex: matches.length > 0 ? 0 : -1
  }
}

export function stepFindMatch(state: FindInPageState, direction: 'next' | 'previous'): FindInPageState {
  const total = state.matches.length
  if (total === 0) return { ...state, activeIndex: -1 }
  const current = state.activeIndex < 0 ? 0 : state.activeIndex
  const nextIndex = direction === 'next' ? (current + 1) % total : (current - 1 + total) % total
  return { ...state, activeIndex: nextIndex }
}

export function formatFindCounter(state: FindInPageState): string {
  if (state.matches.length === 0 || state.activeIndex < 0) return '0 / 0'
  return `${state.activeIndex + 1} / ${state.matches.length}`
}
