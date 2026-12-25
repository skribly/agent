/*
 * Tests of the recently used sessions: moving the focused session to the front, dropping closed sessions, and stepping
 * through the list with Ctrl+Tab and Ctrl+Shift+Tab.
 */
import { describe, expect, it } from 'vitest'
import { pruneRecent, stepRecent, touchRecent } from '../src/shared/recent-sessions'

describe('touchRecent', () => {
  it('moves a session to the front', () => {
    expect(touchRecent(['a', 'b', 'c'], 'c')).toEqual(['c', 'a', 'b'])
    expect(touchRecent(['a', 'b'], 'x')).toEqual(['x', 'a', 'b'])
  })

  it('returns the same list when the session is already first', () => {
    const list = ['a', 'b']
    expect(touchRecent(list, 'a')).toBe(list)
  })
})

describe('pruneRecent', () => {
  it('drops sessions that are gone', () => {
    expect(pruneRecent(['a', 'b', 'c'], (id) => id !== 'b')).toEqual(['a', 'c'])
  })
})

describe('stepRecent', () => {
  const list = ['a', 'b', 'c']

  it('starts at the previous session on Ctrl+Tab', () => {
    expect(stepRecent(list, -1, 1)).toBe(1)
  })

  it('walks further and wraps around', () => {
    expect(stepRecent(list, 1, 1)).toBe(2)
    expect(stepRecent(list, 2, 1)).toBe(0)
  })

  it('goes the other way with Shift', () => {
    expect(stepRecent(list, -1, -1)).toBe(2)
    expect(stepRecent(list, 0, -1)).toBe(2)
  })

  it('does nothing with fewer than two sessions', () => {
    expect(stepRecent(['a'], -1, 1)).toBe(-1)
    expect(stepRecent([], -1, 1)).toBe(-1)
  })
})
