/*
 * Tests the pure rules for pinning and snoozing sessions: order, the attention filter, sanitising a damaged file and
 * the snooze times.
 */

import { describe, expect, it } from 'vitest'
import {
  compactPark,
  hideSnoozed,
  hourFromNow,
  isPinned,
  isSnoozed,
  patchPark,
  sanitizeParks,
  sortByParkThen,
  tomorrowMorning
} from '../src/shared/session-park'

const now = 1_700_000_000_000

describe('session park', () => {
  it('treats a pin, a time and a forever snooze as expected', () => {
    expect(isPinned(undefined)).toBe(false)
    expect(isPinned({ pinned: true })).toBe(true)
    expect(isSnoozed(undefined, now)).toBe(false)
    expect(isSnoozed({ snoozeUntil: now }, now)).toBe(false)
    expect(isSnoozed({ snoozeUntil: now + 1 }, now)).toBe(true)
    expect(isSnoozed({ snoozeUntil: 'forever' }, now)).toBe(true)
  })

  it('hides snoozed attention entries and recounts the unseen ones', () => {
    const snapshot = {
      entries: [
        { id: 'a', seen: false },
        { id: 'b', seen: false },
        { id: 'c', seen: true }
      ],
      count: 2
    }
    const hidden = hideSnoozed(snapshot, { b: { snoozeUntil: 'forever' } }, now)
    expect(hidden.entries.map((e) => e.id)).toEqual(['a', 'c'])
    expect(hidden.count).toBe(1)
  })

  it('sorts pinned first and snoozed last, and keeps the tie order in between', () => {
    const list = [{ id: 's' }, { id: 'n' }, { id: 'p' }, { id: 'x' }]
    const parks = { p: { pinned: true }, s: { snoozeUntil: 'forever' as const } }
    const sorted = sortByParkThen(list, parks, now, (a, b) => a.id.localeCompare(b.id))
    expect(sorted.map((i) => i.id)).toEqual(['p', 'n', 'x', 's'])
  })

  it('drops a damaged record and removes an empty one after a patch', () => {
    expect(sanitizeParks({ bad: 1, ok: { pinned: true, snoozeUntil: 'nope' }, also: { pinned: false } })).toEqual({
      ok: { pinned: true }
    })
    expect(compactPark({ pinned: false })).toBeUndefined()
    const parks = patchPark({ a: { pinned: true } }, 'a', { pinned: false })
    expect(parks).toEqual({})
    expect(patchPark({}, 'a', { pinned: true, snoozeUntil: now + 5 })).toEqual({
      a: { pinned: true, snoozeUntil: now + 5 }
    })
    expect(patchPark({ a: { snoozeUntil: 'forever' } }, 'a', { snoozeUntil: null })).toEqual({})
  })

  it('names an hour from now and tomorrow morning after today', () => {
    expect(hourFromNow(now) - now).toBe(60 * 60 * 1000)
    const from = new Date('2026-11-28T20:15:00').getTime()
    const morning = new Date(tomorrowMorning(from))
    expect(morning.getHours()).toBe(9)
    expect(morning.getMinutes()).toBe(0)
    expect(morning.getDate()).toBe(29)
  })
})
