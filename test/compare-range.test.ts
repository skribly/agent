/*
 * The two ends of a range on the review page: what counts as a point, which range is offered first, what happens to a
 * chosen end that is gone, and when a range runs backwards.
 */
import { describe, expect, it } from 'vitest'
import {
  commitPoint,
  isBackwards,
  NOW,
  parsePoint,
  swapped,
  turnPoint,
  usableRange,
  type RangePoints
} from '../src/shared/compare-range'

const hash = (digit: string): string => digit.repeat(40)
const points: RangePoints = {
  commits: [
    { hash: hash('c'), subject: 'third', date: '2026-12-31T12:00:00+01:00' },
    { hash: hash('b'), subject: 'second', date: '2026-12-31T09:00:00+01:00' },
    { hash: hash('a'), subject: 'first', date: '2026-12-30T09:00:00+01:00' }
  ],
  turns: [{ at: '2026-12-31T11:30:00.000Z', agent: 'claude' }, { at: '2026-12-31T10:00:00.000Z' }]
}
const commit = (digit: string): string => commitPoint(hash(digit))
const turn = (index: number): string => turnPoint(points.turns[index].at)

describe('a point of a range', () => {
  it('is now, a whole commit id or the time of a turn', () => {
    expect(parsePoint(NOW)).toEqual({ kind: 'now' })
    expect(parsePoint(commit('a'))).toEqual({ kind: 'commit', hash: hash('a') })
    expect(parsePoint(`commit:${'0'.repeat(64)}`)).toEqual({ kind: 'commit', hash: '0'.repeat(64) })
    expect(parsePoint(turn(0))).toEqual({ kind: 'turn', at: '2026-12-31T11:30:00.000Z' })
  })

  it('is nothing else, so no option or range reaches git', () => {
    const bad = ['', 'HEAD', 'commit:', 'commit:HEAD', 'commit:abc1234', `commit:--output=x`, `commit:${hash('a')}..x`]
    for (const text of [...bad, `commit:${hash('a')}\n`, 'turn:yesterday', `turn:${hash('a')}`, undefined, 7, {}])
      expect(parsePoint(text)).toBeUndefined()
  })
})

describe('the range on the page', () => {
  it('starts with the last commit and what is not committed yet', () => {
    expect(usableRange(points)).toEqual({ from: commit('b'), to: NOW })
    expect(usableRange({ commits: points.commits.slice(2), turns: [] })).toEqual({ from: commit('a'), to: NOW })
    expect(usableRange({ commits: [], turns: points.turns })).toEqual({ from: turn(0), to: NOW })
    expect(usableRange({ commits: [], turns: [] })).toBeUndefined()
  })

  it('keeps the chosen ends that still exist and replaces the one that is gone', () => {
    const chosen = { from: turn(1), to: turn(0) }
    expect(usableRange(points, chosen)).toEqual(chosen)
    expect(usableRange({ ...points, turns: points.turns.slice(0, 1) }, chosen)).toEqual({
      from: commit('b'),
      to: turn(0)
    })
    expect(usableRange(points, { from: commit('a'), to: commit('d') })).toEqual({ from: commit('a'), to: NOW })
  })

  it('runs backwards when the first end is the later one, whatever its time zone', () => {
    expect(isBackwards(points, { from: commit('a'), to: commit('c') })).toBe(false)
    expect(isBackwards(points, { from: commit('c'), to: commit('a') })).toBe(true)
    expect(isBackwards(points, { from: commit('c'), to: turn(0) })).toBe(false)
    expect(isBackwards(points, { from: turn(0), to: commit('c') })).toBe(true)
    expect(isBackwards(points, { from: NOW, to: turn(0) })).toBe(true)
    expect(isBackwards(points, { from: NOW, to: NOW })).toBe(false)
    expect(swapped({ from: turn(0), to: NOW })).toEqual({ from: NOW, to: turn(0) })
  })
})
