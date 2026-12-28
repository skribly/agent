/*
 * Tests the pure rules for pinning and snoozing sessions: order, the attention filter, sanitising a damaged file and
 * the snooze times.
 */

import { describe, expect, it } from 'vitest'
import {
  activeLabel,
  labelsInUse,
  compactPark,
  groupName,
  sessionLabel,
  sessionGroups,
  hideSnoozed,
  hourFromNow,
  isAway,
  isPinned,
  isSettled,
  isSnoozed,
  patchPark,
  sanitizeParks,
  sortByParkThen,
  tomorrowMorning
} from '../src/shared/session-park'

const now = 1_700_000_000_000
const HOUR = 60 * 60 * 1000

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

  it('keeps a settled session away until it is reopened, unlike a snooze', () => {
    const settled = patchPark({}, 'a', { settledAt: now - 1000 })
    expect(isSettled(settled.a)).toBe(true)
    expect(isAway(settled.a, now + 10 * HOUR)).toBe(true)
    expect(isAway({ snoozeUntil: now + 1 }, now + 2)).toBe(false)
    const snapshot = {
      entries: [
        { id: 'a', seen: false },
        { id: 'b', seen: false }
      ],
      count: 2
    }
    expect(hideSnoozed(snapshot, settled, now)).toEqual({ entries: [{ id: 'b', seen: false }], count: 1 })
    const order = sortByParkThen([{ id: 'a' }, { id: 'b' }], settled, now, () => 0).map((s) => s.id)
    expect(order).toEqual(['b', 'a'])
    expect(patchPark(settled, 'a', { settledAt: null })).toEqual({})
  })

  it('keeps a clean group name and drops an empty one', () => {
    expect(patchPark({}, 'a', { group: '  Release\n 1.3 ' })).toEqual({ a: { group: 'Release 1.3' } })
    expect(patchPark({ a: { group: 'x', pinned: true } }, 'a', { group: null })).toEqual({ a: { pinned: true } })
    expect(patchPark({ a: { group: 'x' } }, 'a', { group: '  ' })).toEqual({})
    expect(sanitizeParks({ a: { group: 5 }, b: { group: 'y' } })).toEqual({ b: { group: 'y' } })
    expect(groupName('n'.repeat(90))).toHaveLength(60)
  })

  it('joins sessions by group: pinned groups first, settled ones last', () => {
    const items = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }))
    const parks = {
      a: { group: 'Done', settledAt: now },
      b: { group: 'Later' },
      c: { group: 'Top', pinned: true },
      d: { group: 'Later', pinned: true }
    }
    const groups = sessionGroups(items, parks)
    expect(groups.map((g) => [g.name, g.items.map((i) => i.id), g.pinned, g.settled])).toEqual([
      ['Top', ['c'], true, false],
      ['Later', ['b', 'd'], false, false],
      ['Done', ['a'], false, true]
    ])
  })

  it('drops a settled time that is not a positive number', () => {
    expect(sanitizeParks({ a: { settledAt: 'yes' }, b: { settledAt: -5 }, c: { settledAt: now } })).toEqual({
      c: { settledAt: now }
    })
    expect(compactPark({ settledAt: Number.NaN })).toBeUndefined()
  })
})

describe('session labels', () => {
  it('cleans a label and drops an empty one', () => {
    expect(sessionLabel('  bug   fix ')).toBe('bug fix')
    expect(sessionLabel('   ')).toBeUndefined()
    expect(sessionLabel(3)).toBeUndefined()
    expect(sessionLabel('x'.repeat(40))).toHaveLength(24)
  })

  it('sets, keeps and removes a label on the park record', () => {
    const set = patchPark({}, 'a', { label: 'review' })
    expect(set.a?.label).toBe('review')
    const pinned = patchPark(set, 'a', { pinned: true })
    expect(pinned.a).toEqual({ pinned: true, label: 'review' })
    expect(patchPark(pinned, 'a', { label: null }).a).toEqual({ pinned: true })
  })

  it('reads a stored label and ignores a damaged one', () => {
    expect(sanitizeParks({ a: { label: ' docs ' }, b: { label: 7 } })).toEqual({ a: { label: 'docs' } })
  })

  it('lists the labels in use and drops a filter whose label is gone', () => {
    const parks = { a: { label: 'review' }, b: { label: 'docs' }, c: { label: 'review' }, d: { pinned: true } }
    expect(labelsInUse(parks)).toEqual(['docs', 'review'])
    expect(activeLabel(parks, 'docs')).toBe('docs')
    expect(activeLabel({ a: { label: 'review' } }, 'docs')).toBe('')
  })
})
