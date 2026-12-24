/*
 * Tests for the recent searches of the session history (src/shared/recent-searches.ts).
 */
import { describe, expect, it } from 'vitest'
import { MAX_RECENT_SEARCHES, readRecentSearches, rememberSearch } from '../src/shared/recent-searches'

describe('rememberSearch', () => {
  it('puts the newest search first', () => {
    expect(rememberSearch(['a'], 'b')).toEqual(['b', 'a'])
  })

  it('moves a repeated search to the front, ignoring case and spaces', () => {
    expect(rememberSearch(['login', 'sync'], '  LOGIN ')).toEqual(['LOGIN', 'sync'])
  })

  it('keeps at most the limit', () => {
    const list = Array.from({ length: MAX_RECENT_SEARCHES }, (_, i) => `q${i}`)
    const next = rememberSearch(list, 'new')
    expect(next).toHaveLength(MAX_RECENT_SEARCHES)
    expect(next[0]).toBe('new')
    expect(next).not.toContain(`q${MAX_RECENT_SEARCHES - 1}`)
  })

  it('ignores an empty search', () => {
    expect(rememberSearch(['a'], '   ')).toEqual(['a'])
  })
})

describe('readRecentSearches', () => {
  it('reads a stored list', () => {
    expect(readRecentSearches(JSON.stringify(['a', 'b']))).toEqual(['a', 'b'])
  })

  it('reads nothing from a missing or broken value', () => {
    expect(readRecentSearches(null)).toEqual([])
    expect(readRecentSearches('{')).toEqual([])
    expect(readRecentSearches('{"a":1}')).toEqual([])
    expect(readRecentSearches(JSON.stringify(['a', 3, '', '  b  ']))).toEqual(['a', 'b'])
  })
})
