/*
 * Tests for named concurrency pools: valid names and limits, unique names, and starting the next waiting items
 * up to each pool's cap while leaving the rest in order.
 */
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_POOL_LIMIT,
  limitFor,
  nextInPools,
  parsePool,
  parsePoolName,
  parsePools,
  poolLimit
} from '../src/shared/concurrency-pools'

describe('concurrency pools', () => {
  it('trims a pool name and rejects an empty or overlong one', () => {
    expect(parsePoolName('  builds  ')).toBe('builds')
    expect(parsePoolName('')).toBeUndefined()
    expect(parsePoolName('   ')).toBeUndefined()
    expect(parsePoolName('x'.repeat(41))).toBeUndefined()
  })

  it('clamps a pool limit and falls back to the default', () => {
    expect(poolLimit(4)).toBe(4)
    expect(poolLimit(0)).toBe(1)
    expect(poolLimit(99)).toBe(16)
    expect(poolLimit('nope')).toBe(DEFAULT_POOL_LIMIT)
  })

  it('parses unique pools and keeps the first name when two differ only by case', () => {
    expect(parsePools([{ name: 'builds', limit: 4 }, { name: 'Builds', limit: 2 }, { name: '' }])).toEqual([
      { name: 'builds', limit: 4 }
    ])
    expect(parsePool({ name: ' review ', limit: 3.6 })).toEqual({ name: 'review', limit: 4 })
  })

  it('starts waiting items up to the cap and leaves the rest in order', () => {
    const pools = parsePools([
      { name: 'builds', limit: 2 },
      { name: 'review', limit: 1 }
    ])
    expect(
      nextInPools(
        [
          { id: 'a', pool: 'builds', status: 'running' },
          { id: 'b', pool: 'builds', status: 'waiting' },
          { id: 'c', pool: 'builds', status: 'waiting' },
          { id: 'd', pool: 'review', status: 'waiting' },
          { id: 'e', pool: 'review', status: 'waiting' }
        ],
        pools
      )
    ).toEqual(['b', 'd'])
  })

  it('treats an unknown pool as a cap of one', () => {
    expect(limitFor('mystery', [])).toBe(1)
    expect(
      nextInPools(
        [
          { id: 'a', pool: 'mystery', status: 'waiting' },
          { id: 'b', pool: 'mystery', status: 'waiting' }
        ],
        []
      )
    ).toEqual(['a'])
  })
})
