/*
 * Tests of the terminal search: matches in the scrollback lines, ignoring case, without overlaps, the cap, and
 * stepping to the next and previous match with wrap-around.
 */
import { describe, expect, it } from 'vitest'
import { findTerminalMatches, stepMatch } from '../src/shared/terminal-search'

describe('findTerminalMatches', () => {
  const lines = ['Error: one', 'ok', 'error ERROR error']

  it('finds every match and ignores case', () => {
    expect(findTerminalMatches(lines, 'error')).toEqual([
      { line: 0, column: 0, length: 5 },
      { line: 2, column: 0, length: 5 },
      { line: 2, column: 6, length: 5 },
      { line: 2, column: 12, length: 5 }
    ])
  })

  it('does not overlap matches', () => {
    expect(findTerminalMatches(['aaaa'], 'aa')).toHaveLength(2)
  })

  it('finds nothing for an empty query', () => {
    expect(findTerminalMatches(lines, '')).toEqual([])
  })

  it('caps the number of matches', () => {
    expect(
      findTerminalMatches(
        Array.from({ length: 3000 }, () => 'x'),
        'x'
      )
    ).toHaveLength(2000)
  })
})

describe('stepMatch', () => {
  it('moves forward and back and wraps around', () => {
    expect(stepMatch(3, 0, 1)).toBe(1)
    expect(stepMatch(3, 2, 1)).toBe(0)
    expect(stepMatch(3, 0, -1)).toBe(2)
  })

  it('starts at the first or the last match', () => {
    expect(stepMatch(3, -1, 1)).toBe(0)
    expect(stepMatch(3, -1, -1)).toBe(2)
    expect(stepMatch(0, -1, 1)).toBe(-1)
  })
})
