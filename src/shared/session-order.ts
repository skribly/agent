/*
 * Pure rules for the order of agent sessions that a person sets by hand in the sidebar of the Agents view.
 *
 * The place is a number in the session's park record (`order`), so it survives a restart. It counts inside one list: the
 * sessions of one group, or of one workspace without a group. A move numbers the whole list again, also the sessions a
 * label filter hides, and a session without a number (a new one) stands after the numbered ones. Pinned sessions stay
 * first and snoozed or settled ones last, whatever their number. A session that joins or leaves a group loses its number.
 *
 * moveBeside answers with the new order of the ids, or undefined when the move changes nothing: over another list, or
 * past the edge of the pinned or the parked sessions.
 */
import { patchPark, sortByParkThen, type SessionParks } from './session-park'

export interface OrderRow {
  id: string
  ws: string
}

export type OrderSide = 'before' | 'after'

export const byHand =
  (parks: SessionParks) =>
  (a: { id: string }, b: { id: string }): number => {
    const x = parks[a.id]?.order ?? Infinity
    const y = parks[b.id]?.order ?? Infinity
    return x === y ? 0 : x < y ? -1 : 1
  }

const listKey = (row: OrderRow, parks: SessionParks): string => {
  const group = parks[row.id]?.group
  return group ? `group:${group}` : `workspace:${row.ws}`
}

export function listWith<T extends OrderRow>(rows: readonly T[], parks: SessionParks, id: string): T[] {
  const own = rows.find((row) => row.id === id)
  return own ? rows.filter((row) => listKey(row, parks) === listKey(own, parks)) : []
}

export function orderParks(parks: SessionParks, ids: readonly string[]): SessionParks {
  return ids.reduce((next, id, i) => patchPark(next, id, { order: i + 1 }), parks)
}

export function moveBeside(
  rows: readonly OrderRow[],
  parks: SessionParks,
  now: number,
  move: { id: string; target: string; side: OrderSide }
): string[] | undefined {
  const { id, target, side } = move
  const list = listWith(rows, parks, id).map((row) => row.id)
  if (id === target || !list.includes(target)) return undefined
  const rest = list.filter((other) => other !== id)
  const ids = rest.toSpliced(rest.indexOf(target) + (side === 'after' ? 1 : 0), 0, id)
  const next = orderParks(parks, ids)
  const sorted = sortByParkThen(
    ids.map((other) => ({ id: other })),
    next,
    now,
    byHand(next)
  ).map((row) => row.id)
  return sorted.some((other, i) => other !== list[i]) ? sorted : undefined
}
