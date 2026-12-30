/*
 * Verifies in-page text matching, case sensitivity, wrap-around next/previous
 * stepping, and match counter formatting for the browser find bar.
 */

import { describe, expect, it } from 'vitest'
import { createFindInPageState, formatFindCounter, stepFindMatch } from '../src/shared/browser-find-in-page'

describe('browser-find-in-page', () => {
  it('finds matches and steps next/previous with wrap-around', () => {
    let state = createFindInPageState('Alpha beta alpha ALPHA', 'alpha', false)
    expect(state.matches).toHaveLength(3)
    expect(formatFindCounter(state)).toBe('1 / 3')

    state = stepFindMatch(state, 'next')
    expect(formatFindCounter(state)).toBe('2 / 3')

    state = stepFindMatch(state, 'next')
    expect(formatFindCounter(state)).toBe('3 / 3')

    state = stepFindMatch(state, 'next')
    expect(formatFindCounter(state)).toBe('1 / 3')

    state = stepFindMatch(state, 'previous')
    expect(formatFindCounter(state)).toBe('3 / 3')
  })

  it('respects case sensitivity and handles zero matches', () => {
    const sensitive = createFindInPageState('Alpha alpha', 'Alpha', true)
    expect(sensitive.matches).toHaveLength(1)

    const empty = createFindInPageState('Hello world', 'missing')
    expect(formatFindCounter(empty)).toBe('0 / 0')
  })
})
