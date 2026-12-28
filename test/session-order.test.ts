/*
 * Tests of the order of sessions set by hand: a move inside one list, the lists it cannot cross, pinned and parked
 * sessions, new sessions, sessions hidden by a label filter, damaged numbers and a session that changes its group.
 */

import { describe, expect, it } from 'vitest'
import { byHand, listWith, moveBeside, orderParks, type OrderRow, type OrderSide } from '../src/shared/session-order'
import { patchPark, sanitizeParks, sortByParkThen, type SessionParks } from '../src/shared/session-park'

const now = 1_700_000_000_000
const rowsOf = (...ids: string[]): OrderRow[] => ids.map((id) => ({ id, ws: '/work/app' }))
const sorted = (rows: OrderRow[], parks: SessionParks): string[] =>
  sortByParkThen(rows, parks, now, byHand(parks)).map((row) => row.id)
const move = (
  rows: OrderRow[],
  parks: SessionParks,
  id: string,
  side: OrderSide,
  target: string
): string[] | undefined => moveBeside(sortByParkThen(rows, parks, now, byHand(parks)), parks, now, { id, target, side })

describe('order of sessions set by hand', () => {
  it('puts a session before or after another one and keeps the rest', () => {
    const rows = rowsOf('a', 'b', 'c', 'd')
    expect(move(rows, {}, 'd', 'before', 'b')).toEqual(['a', 'd', 'b', 'c'])
    expect(move(rows, {}, 'a', 'after', 'c')).toEqual(['b', 'c', 'a', 'd'])
  })

  it('keeps the order it was given, and the next move starts from it', () => {
    const rows = rowsOf('a', 'b', 'c')
    const parks = orderParks({}, ['c', 'a', 'b'])
    expect(sorted(rows, parks)).toEqual(['c', 'a', 'b'])
    expect(move(rows, parks, 'b', 'before', 'c')).toEqual(['b', 'c', 'a'])
  })

  it('changes nothing for a move that leads nowhere', () => {
    const rows = rowsOf('a', 'b')
    expect(move(rows, {}, 'a', 'before', 'a')).toBeUndefined()
    expect(move(rows, {}, 'a', 'before', 'b')).toBeUndefined()
    expect(move(rows, {}, 'gone', 'before', 'b')).toBeUndefined()
    expect(move(rows, {}, 'a', 'before', 'gone')).toBeUndefined()
  })

  it('does not cross into another workspace or group', () => {
    const rows = [...rowsOf('a', 'b', 'c'), { id: 'x', ws: '/work/other' }]
    const parks = { b: { group: 'Release' }, x: { group: 'Release' } }
    expect(listWith(rows, parks, 'a').map((row) => row.id)).toEqual(['a', 'c'])
    expect(listWith(rows, parks, 'x').map((row) => row.id)).toEqual(['b', 'x'])
    expect(move(rows, parks, 'a', 'after', 'b')).toBeUndefined()
    expect(move(rows, parks, 'x', 'before', 'b')).toEqual(['x', 'b'])
  })

  it('does not mix up a group and a workspace of the same name', () => {
    const rows = rowsOf('a', 'b')
    expect(listWith(rows, { b: { group: '/work/app' } }, 'a')).toHaveLength(1)
  })

  it('leaves pinned sessions first and settled or snoozed ones last', () => {
    const rows = rowsOf('p', 'q', 'a', 'b', 's')
    const parks: SessionParks = { p: { pinned: true }, q: { pinned: true }, s: { settledAt: now } }
    expect(move(rows, parks, 'a', 'before', 'p')).toBeUndefined()
    expect(move(rows, parks, 'b', 'before', 'p')).toEqual(['p', 'q', 'b', 'a', 's'])
    expect(move(rows, parks, 'p', 'after', 's')).toEqual(['q', 'p', 'a', 'b', 's'])
  })

  it('adds a new session after the ordered ones', () => {
    const parks = orderParks({}, ['b', 'a'])
    expect(sorted(rowsOf('a', 'new', 'b'), parks)).toEqual(['b', 'a', 'new'])
  })

  it('keeps the other marks of a session and drops a damaged number', () => {
    expect(orderParks({ a: { pinned: true, label: 'x' } }, ['a'])).toEqual({
      a: { pinned: true, label: 'x', order: 1 }
    })
    expect(sanitizeParks({ a: { order: 2 }, b: { order: 'first' }, c: { order: -1 }, d: { order: null } })).toEqual({
      a: { order: 2 }
    })
    expect(patchPark({ a: { order: 2 } }, 'a', { order: null })).toEqual({})
    expect(patchPark({ a: { order: 2 } }, 'a', { pinned: true })).toEqual({ a: { order: 2, pinned: true } })
  })
})
