/*
 * Checks the reminder about a session that was left without a snooze: which sessions are reported, in which order, and
 * that each one is announced once until somebody comes back to it or its snooze ends.
 */
import { describe, expect, it } from 'vitest'
import {
  laterActivity,
  leftNews,
  leftSessions,
  normalizeRemindDays,
  type LeftCandidate
} from '../src/shared/session-left'
import { nextWeekMorning, type SessionParks } from '../src/shared/session-park'
import { DAY_MS } from '../src/shared/session-settle'

const NOW = 100 * DAY_MS
const session = (id: string, patch: Partial<LeftCandidate> = {}): LeftCandidate => ({
  id,
  status: 'idle',
  kind: 'claude',
  agent: 'claude',
  ...patch
})
const ids = (
  sessions: LeftCandidate[],
  activity: Record<string, number>,
  parks: SessionParks = {},
  unseen?: Set<string>
): string[] => leftSessions(sessions, { days: 3, now: NOW, parks, activity, unseen }).map((s) => s.id)

describe('which sessions were left', () => {
  it('reports sessions after the chosen days, the one left for the longest time first', () => {
    const activity = { a: NOW - 3 * DAY_MS, b: NOW - 3 * DAY_MS + 1, c: NOW - 9 * DAY_MS }
    expect(ids([session('a'), session('b'), session('c')], activity)).toEqual(['c', 'a'])
  })
  it('counts a question nobody answered and an ended session, but not one that works or starts', () => {
    const sessions = (['blocked', 'exited', 'done', 'working', 'starting'] as const).map((status) =>
      session(status, { status })
    )
    const activity = Object.fromEntries(sessions.map((s) => [s.id, 0]))
    expect(ids(sessions, activity)).toEqual(['blocked', 'done', 'exited'])
  })
  it('leaves out pinned, snoozed, settled and hidden sessions and a plain terminal', () => {
    const sessions = [
      session('pinned'),
      session('snoozed'),
      session('forever'),
      session('settled'),
      session('back'),
      session('hidden', { hidden: true }),
      session('shell', { kind: 'shell', agent: undefined })
    ]
    const parks: SessionParks = {
      pinned: { pinned: true },
      snoozed: { snoozeUntil: NOW + 1 },
      forever: { snoozeUntil: 'forever' },
      settled: { settledAt: 1 },
      back: { snoozeUntil: NOW }
    }
    expect(ids(sessions, Object.fromEntries(sessions.map((s) => [s.id, 0])), parks)).toEqual(['back'])
  })
  it('leaves out a session whose result waits unseen in the inbox and one without a known activity', () => {
    expect(ids([session('a'), session('b'), session('c')], { a: 0, b: 0 }, {}, new Set(['a']))).toEqual(['b'])
  })
  it('reports nothing with the setting on never', () => {
    expect(leftSessions([session('a')], { days: 0, now: NOW, parks: {}, activity: { a: 0 } })).toEqual([])
  })
  it('takes only the offered numbers of days from the settings file', () => {
    expect([0, 1, 30, 2, '7', undefined].map(normalizeRemindDays)).toEqual([0, 1, 30, 3, 3, 3])
  })
})

describe('what is announced', () => {
  const left = [{ id: 'a', since: 5 }]
  it('tells about a session once', () => {
    const first = leftNews(left, {}, {})
    expect(first).toEqual({ news: ['a'], told: { a: 5 } })
    expect(leftNews(left, {}, first.told).news).toEqual([])
  })
  it('tells again after somebody came back and left, and after the snooze ended', () => {
    expect(leftNews([{ id: 'a', since: 9 }], {}, { a: 5 }).news).toEqual(['a'])
    expect(leftNews(left, { a: { snoozeUntil: 8 } }, { a: 5 })).toEqual({ news: ['a'], told: { a: 8 } })
  })
  it('forgets sessions that are not on the list any more', () => {
    expect(leftNews(left, {}, { a: 5, gone: 1 }).told).toEqual({ a: 5 })
  })
})

describe('the times', () => {
  it('never go back when an older answer comes later', () => {
    expect(laterActivity({ a: 5, b: 1 }, { a: 3, c: 2 })).toEqual({ a: 5, b: 1, c: 2 })
  })
  it('a snooze for a week ends in the morning', () => {
    const until = new Date(nextWeekMorning(new Date(2026, 0, 28, 22, 30).getTime()))
    expect([until.getMonth(), until.getDate(), until.getHours(), until.getMinutes()]).toEqual([1, 4, 9, 0])
  })
})
