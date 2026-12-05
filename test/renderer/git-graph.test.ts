/*
 * Tests Git graph lane layout for linear, branched, merged, and incomplete histories.
 * The tests verify lane consistency across representative and randomized commit graphs.
 *
 * The check verifies lane consistency: each row starts with exactly the lanes the previous one ended with,
 * a commit sits on the lane that was waiting for it, and each parent gets a lane that waits for it from then on.
 */

import { describe, expect, it } from 'vitest'
import type { GitCommit } from '@shared/types'
import { layout, type GraphRow } from '../../src/renderer/src/components/GitGraph'

const commit = (hash: string, ...parents: string[]): GitCommit => ({
  hash,
  parents,
  author: 'Jan',
  email: 'jan@example.com',
  date: '2026-10-29T12:00:00Z',
  subject: hash,
  refs: []
})
const byHash = (rows: GraphRow[]) => Object.fromEntries(rows.map((r) => [r.commit.hash, r]))
const sorted = (lanes: number[]) => [...lanes].toSorted((a, b) => a - b)

function verify(commits: GitCommit[]) {
  const { rows, width } = layout(commits)
  expect(rows.map((r) => r.commit.hash)).toEqual(commits.map((c) => c.hash))
  let waitingFor = new Map<number, string>()
  for (const row of rows) {
    const waiting = [...waitingFor]
      .filter(([, hash]) => hash === row.commit.hash)
      .map(([lane]) => lane)
      .toSorted((a, b) => a - b)
    expect(row.incoming).toEqual(waiting)
    expect(row.lane).toBe(waiting.length ? waiting[0] : row.lane)
    expect(waiting.length > 0 || !waitingFor.has(row.lane)).toBe(true)
    expect(sorted(row.through)).toEqual(sorted([...waitingFor.keys()].filter((lane) => !waiting.includes(lane))))
    expect(row.through).not.toContain(row.lane)
    expect(row.outgoing).toHaveLength(row.commit.parents.length)

    const next = new Map([...waitingFor].filter(([lane]) => !waiting.includes(lane)))
    row.commit.parents.forEach((parent, i) => {
      const lane = row.outgoing[i]
      expect(next.has(lane) ? next.get(lane) : parent).toBe(parent)
      next.set(lane, parent)
    })
    for (const lane of [row.lane, ...row.through, ...row.incoming, ...row.outgoing]) expect(lane).toBeLessThan(width)
    waitingFor = next
  }
  return { rows, width, byHash: byHash(rows) }
}

describe('layout (GitGraph)', () => {
  it('pusta historia', () => {
    expect(layout([])).toEqual({ rows: [], width: 1 })
  })

  it('historia liniowa zostaje na jednym torze', () => {
    const { rows, width } = verify([commit('d', 'c'), commit('c', 'b'), commit('b', 'a'), commit('a')])
    expect(width).toBe(1)
    expect(rows.map((r) => r.lane)).toEqual([0, 0, 0, 0])
    expect(rows[0].incoming).toEqual([])
    expect(rows[1].incoming).toEqual([0])
    expect(rows[3].outgoing).toEqual([])
  })

  it('gałąź i merge: drugi rodzic dostaje nowy tor, który wraca do głównego', () => {
    const { width, byHash: r } = verify([
      commit('m', 'c', 'f'),
      commit('f', 'e'),
      commit('c', 'b'),
      commit('e', 'b'),
      commit('b', 'a'),
      commit('a')
    ])
    expect(width).toBe(2)
    expect(r.m.outgoing).toEqual([0, 1])
    expect(r.f).toMatchObject({ lane: 1, incoming: [1], outgoing: [1], through: [0] })
    expect(r.c).toMatchObject({ lane: 0, through: [1] })
    expect(r.e).toMatchObject({ lane: 1, outgoing: [0] })
    expect(r.b).toMatchObject({ lane: 0, incoming: [0], through: [] })
  })

  it('merge octopus z trzema rodzicami', () => {
    const { width, byHash: r } = verify([
      commit('o', 'x', 'y', 'z'),
      commit('x', 'r'),
      commit('y', 'r'),
      commit('z', 'r'),
      commit('r')
    ])
    expect(width).toBe(3)
    expect(r.o.outgoing).toEqual([0, 1, 2])
    expect(r.y.outgoing).toEqual([0])
    expect(r.z.outgoing).toEqual([0])
    expect(r.r).toMatchObject({ lane: 0, incoming: [0], through: [] })
  })

  it('dwie gałęzie z tego samego rodzica łączą się na jednym torze', () => {
    const { byHash: r } = verify([commit('t1', 'b'), commit('t2', 'b'), commit('b', 'a'), commit('a')])
    expect(r.t2).toMatchObject({ lane: 1, outgoing: [0], through: [0] })
    expect(r.b.incoming).toEqual([0])
  })

  it('kilka korzeni (niezależne historie) dostaje osobne tory, zwolnione tory są używane ponownie', () => {
    const { width, byHash: r } = verify([
      commit('x2', 'x1'),
      commit('y2', 'y1'),
      commit('x1'),
      commit('y1'),
      commit('z1')
    ])
    expect(width).toBe(2)
    expect(r.y2).toMatchObject({ lane: 1, through: [0] })
    expect(r.x1).toMatchObject({ lane: 0, outgoing: [], through: [1] })
    expect(r.y1).toMatchObject({ lane: 1, incoming: [1], through: [] })
    expect(r.z1).toMatchObject({ lane: 0, incoming: [], through: [] })
  })

  it('merge, którego drugi rodzic już ma swój tor', () => {
    const { rows } = verify([
      commit('m2', 'm1', 'f2'),
      commit('f2', 'f1'),
      commit('m1', 'a', 'f1'),
      commit('f1', 'a'),
      commit('a')
    ])
    expect(rows).toHaveLength(5)
  })

  it('ucięta historia (rodzice spoza listy) zostawia otwarte tory', () => {
    const { rows } = verify([commit('c', 'b'), commit('x', 'w', 'v')])
    expect(rows[1]).toMatchObject({ lane: 1, through: [0], outgoing: [1, 2] })
  })

  it('losowe historie zachowują spójność torów', () => {
    let seed = 42
    const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
    for (let round = 0; round < 60; round++) {
      const n = 5 + Math.floor(random() * 40)
      const commits: GitCommit[] = []
      for (let i = 0; i < n; i++) {
        const older = Array.from({ length: n - i - 1 }, (_, k) => `c${i + 1 + k}`)
        const roll = random()
        const count = !older.length || roll < 0.05 ? 0 : roll < 0.75 ? 1 : roll < 0.95 ? 2 : 3
        const parents = new Set<string>()
        while (parents.size < Math.min(count, older.length))
          parents.add(older[Math.floor(random() ** 2 * Math.min(older.length, 6))])
        commits.push(commit(`c${i}`, ...parents))
      }
      expect(verify(commits).rows).toHaveLength(n)
    }
  })
})
