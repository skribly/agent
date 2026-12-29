/*
 * Tests that the file search query with a long run of blanks is read in linear time: `(.*?)...?\s*$` rescanned the run
 * from every start in it, and 100 KB took about 9 s. The query, line and column stay as they were.
 */
import { describe, expect, it } from 'vitest'
import { parseQuery } from '../src/renderer/src/components/code/fuzzy'

const millis = (fn: () => unknown): number => {
  const started = Date.now()
  fn()
  return Date.now() - started
}

describe('file search query in linear time', () => {
  it('reads 100 KB of blanks inside the query in well under a second', () => {
    expect(millis(() => parseQuery(`a${' '.repeat(100_000)}b`))).toBeLessThan(1000)
  })

  it('still reads the line and the column', () => {
    expect(parseQuery('a.ts:1:2')).toEqual({ query: 'a.ts', line: 1, col: 2 })
    expect(parseQuery('a.ts:7')).toEqual({ query: 'a.ts', line: 7, col: undefined })
    expect(parseQuery('a\nb:1')).toEqual({ query: 'a\nb:1', line: undefined, col: undefined })
  })
})
