/*
 * Tests of the day of the agents: marks and totals belong to one calendar day, a pane's turn is counted once, an agent
 * that only starts is not a turn, a damaged stored day reads as empty, and the budget follows the two thresholds.
 */
import { describe, expect, it } from 'vitest'
import {
  MIN_TURN_MS,
  dayBudget,
  dayTotals,
  emptyDay,
  markDay,
  nextPaneRun,
  paneMark,
  sanitizeDay,
  type HarnessMark,
  type PaneRun
} from '../src/shared/harness'
import type { TerminalStatus } from '../src/shared/types'

const MONDAY = '2026-12-28'
const TUESDAY = '2026-12-29'

const marksOf = (steps: Array<[TerminalStatus, number, number?]>): Array<HarnessMark | undefined> => {
  let run: PaneRun | undefined
  return steps.map(([status, at, exitCode]) => {
    const mark = paneMark(run, { status, exitCode }, at)
    run = nextPaneRun(run, status, at)
    return mark
  })
}

describe('the day of the agents', () => {
  it('adds up the turns and errors of one day per session', () => {
    let day = emptyDay(MONDAY)
    day = markDay(day, MONDAY, 'a', 'turn')
    day = markDay(day, MONDAY, 'a', 'turn')
    day = markDay(day, MONDAY, 'b', 'failed')
    expect(dayTotals(day, MONDAY)).toEqual({ sessions: 2, turns: 2, failed: 1 })
  })

  it('starts from nothing on the next day', () => {
    const monday = markDay(emptyDay(MONDAY), MONDAY, 'a', 'turn')
    expect(dayTotals(monday, TUESDAY)).toEqual({ sessions: 0, turns: 0, failed: 0 })
    expect(dayTotals(markDay(monday, TUESDAY, 'b', 'turn'), TUESDAY)).toEqual({ sessions: 1, turns: 1, failed: 0 })
  })

  it('counts a session that works now, and never twice', () => {
    const day = markDay(emptyDay(MONDAY), MONDAY, 'a', 'turn')
    expect(dayTotals(day, MONDAY, ['a', 'b']).sessions).toBe(2)
    expect(dayTotals(day, TUESDAY, ['a']).sessions).toBe(1)
  })

  it('reads a stored day and drops what is damaged', () => {
    const day = markDay(emptyDay(MONDAY), MONDAY, 'a', 'turn')
    expect(sanitizeDay(JSON.parse(JSON.stringify(day)))).toEqual(day)
    expect(sanitizeDay({ day: MONDAY, sessions: { a: { turns: -1, failed: 'x' }, b: null } })).toEqual(emptyDay(MONDAY))
    for (const raw of [undefined, null, [], 'x', { day: 'yesterday', sessions: {} }, { sessions: {} }])
      expect(dayTotals(sanitizeDay(raw), MONDAY)).toEqual({ sessions: 0, turns: 0, failed: 0 })
    expect(sanitizeDay({ day: MONDAY, sessions: [] })).toEqual(emptyDay(MONDAY))
  })
})

describe('the marks of a pane', () => {
  it('counts a turn once, when it is done', () => {
    expect(
      marksOf([
        ['starting', 0],
        ['working', 100],
        ['done', 9000],
        ['idle', 9500]
      ])
    ).toEqual([undefined, undefined, 'turn', undefined])
  })

  it('keeps one turn across a question to the person', () => {
    expect(
      marksOf([
        ['working', 0],
        ['blocked', 2000],
        ['working', 5000],
        ['idle', MIN_TURN_MS]
      ])
    ).toEqual([undefined, undefined, undefined, 'turn'])
  })

  it('does not count an agent that only starts', () => {
    expect(
      marksOf([
        ['starting', 0],
        ['working', 100],
        ['idle', 2500]
      ])
    ).toEqual([undefined, undefined, undefined])
  })

  it('tells an error from a clean end and from an exit after the work', () => {
    expect(
      marksOf([
        ['working', 0],
        ['exited', 900, 1]
      ])[1]
    ).toBe('failed')
    expect(
      marksOf([
        ['starting', 0],
        ['exited', 900, 127]
      ])[1]
    ).toBe('failed')
    expect(
      marksOf([
        ['working', 0],
        ['exited', 900, 0]
      ])[1]
    ).toBe('turn')
    expect(
      marksOf([
        ['idle', 0],
        ['exited', 900, 1]
      ])[1]
    ).toBeUndefined()
  })
})

describe('the daily budget', () => {
  it('has no level without a budget', () => {
    expect(dayBudget(5, 0)).toBeUndefined()
  })

  it('is near from 80% and over from 100%', () => {
    expect(dayBudget(7.9, 10)?.level).toBe('ok')
    expect(dayBudget(8, 10)?.level).toBe('near')
    expect(dayBudget(10, 10)).toEqual({ share: 1, level: 'over' })
  })
})
