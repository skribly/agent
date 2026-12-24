/*
 * Tests the search in an open chat: plain text without case, positions that stay right after letters that change length
 * in lower case, the limit, and the order of the matches.
 */
import { describe, expect, it } from 'vitest'
import { findText, firstMatch, nextMatch } from '../src/shared/chat-find'

const found = (text: string, query: string) => findText(text, query).map((m) => text.slice(m.start, m.end))

describe('findText', () => {
  it('ignores case, also outside ASCII', () => {
    expect(found('Żółw i ŻÓŁW, żółw', 'żółw')).toEqual(['Żółw', 'ŻÓŁW', 'żółw'])
  })

  it('takes the query as plain text', () => {
    expect(found('a.b axb (a.b)* [x]', 'a.b')).toEqual(['a.b', 'a.b'])
    expect(found('call(x)* and \\d+ / $1', '(x)*')).toEqual(['(x)*'])
    expect(found('call(x)* and \\d+ / $1', '\\d+ / $')).toEqual(['\\d+ / $'])
    expect(found('a-b {1} | c^', '{1} | c^')).toEqual(['{1} | c^'])
  })

  it('keeps positions right after a letter that grows in lower case', () => {
    expect(found('İİİ test', 'test')).toEqual(['test'])
  })

  it('does not overlap, stops at the limit and finds nothing for an empty query', () => {
    expect(findText('aaaa', 'aa')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 }
    ])
    expect(findText('aaaa', 'a', 3)).toHaveLength(3)
    expect(findText('aaaa', 'a', 0)).toEqual([])
    expect(findText('a b', '  ')).toEqual([])
  })
})

describe('the order of matches', () => {
  it('starts with the first match in view or below, else with the last one', () => {
    expect(firstMatch([10, 200, 400], 150)).toBe(1)
    expect(firstMatch([10, 200], 900)).toBe(1)
    expect(firstMatch([], 0)).toBe(-1)
  })

  it('steps in both directions and wraps', () => {
    expect([nextMatch(3, 0, 1), nextMatch(3, 2, 1), nextMatch(3, 0, -1), nextMatch(3, 1, -1)]).toEqual([1, 0, 2, 0])
    expect([nextMatch(3, -1, 1), nextMatch(3, -1, -1), nextMatch(0, -1, 1)]).toEqual([0, 2, -1])
  })
})
