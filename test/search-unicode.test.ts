/*
 * Document and terminal searches keep the position of a match after letters such as İ,
 * which become longer in lowercase.
 */
import { describe, expect, it } from 'vitest'
import { searchDocs } from '../src/shared/documents'
import { findTerminalMatches } from '../src/shared/terminal-search'

describe('search offsets with Unicode text', () => {
  it('selects terminal matches in the original line', () => {
    const line = 'İ😀 İ error ERROR İ'
    const matches = findTerminalMatches([line], 'error')
    expect(matches.map((match) => line.slice(match.column, match.column + match.length))).toEqual(['error', 'ERROR'])
    expect(
      findTerminalMatches([line], 'i').map((match) => line.slice(match.column, match.column + match.length))
    ).toEqual(['İ', 'İ', 'İ'])
    expect(findTerminalMatches(['plain Error'], 'error')).toEqual([{ line: 0, column: 6, length: 5 }])
  })

  it('shows the searched word in a document snippet', () => {
    for (const prefix of ['x'.repeat(100), 'İ'.repeat(100)]) {
      const text = `${prefix} ${'middle '.repeat(20)}needle ${'after '.repeat(30)}`
      const hits = searchDocs([{ path: 'a.md', title: 'a', text }], 'NEEDLE')
      expect(hits).toHaveLength(1)
      expect(hits[0]?.snippet).toContain('needle')
    }
  })
})
