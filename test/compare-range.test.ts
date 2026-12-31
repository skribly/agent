/*
 * Verifies commit-pair range normalisation and two-turn file snapshot diffing
 * for comparing any two commits or any two turns.
 */

import { describe, expect, it } from 'vitest'
import { buildCommitPairSpec, compareTurnSnapshots } from '../src/shared/compare-range'

describe('compare-range', () => {
  it('orders commits chronologically into a git range string', () => {
    const spec = buildCommitPairSpec({ hash: 'bbb222', at: 200 }, { hash: 'aaa111', at: 100 })

    expect(spec.reversed).toBe(true)
    expect(spec.fromHash).toBe('aaa111')
    expect(spec.toHash).toBe('bbb222')
    expect(spec.range).toBe('aaa111..bbb222')
  })

  it('classifies added, modified, and deleted files between any two turns', () => {
    const diff = compareTurnSnapshots(
      {
        turnId: 't5',
        turnIndex: 5,
        files: { 'a.ts': 'v2', 'c.ts': 'new', 'same.ts': 'ok' }
      },
      {
        turnId: 't2',
        turnIndex: 2,
        files: { 'a.ts': 'v1', 'b.ts': 'old', 'same.ts': 'ok' }
      }
    )

    expect(diff.fromTurnId).toBe('t2')
    expect(diff.toTurnId).toBe('t5')
    expect(diff.changes).toEqual([
      { path: 'a.ts', status: 'modified' },
      { path: 'b.ts', status: 'deleted' },
      { path: 'c.ts', status: 'added' }
    ])
  })
})
