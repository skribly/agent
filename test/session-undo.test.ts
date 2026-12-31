/*
 * Verifies timed push, expiry pruning, and targeted or LIFO consumption
 * for reversible session undo actions.
 */

import { describe, expect, it } from 'vitest'
import {
  consumeSessionUndo,
  pruneExpiredUndos,
  pushSessionUndo,
  type SessionUndoEntry
} from '../src/shared/session-undo'

describe('session-undo', () => {
  it('pushes reversible actions and consumes the latest valid entry', () => {
    let stack: SessionUndoEntry<{ pinned?: boolean }>[] = []
    stack = pushSessionUndo(
      stack,
      { id: 'u1', sessionId: 's1', action: 'unpin', previousState: { pinned: true } },
      { now: 1_000, ttlMs: 5_000 }
    )
    stack = pushSessionUndo(
      stack,
      { id: 'u2', sessionId: 's2', action: 'archive', previousState: { pinned: false } },
      { now: 2_000, ttlMs: 5_000 }
    )

    const consumed = consumeSessionUndo(stack, undefined, 3_000)
    expect(consumed.entry?.id).toBe('u2')
    expect(consumed.remaining.map((e) => e.id)).toEqual(['u1'])
  })

  it('prunes expired undo entries after their TTL elapses', () => {
    const stack = pushSessionUndo(
      [],
      { id: 'u1', sessionId: 's1', action: 'snooze', previousState: {} },
      { now: 1_000, ttlMs: 4_000 }
    )

    expect(pruneExpiredUndos(stack, 4_999)).toHaveLength(1)
    expect(pruneExpiredUndos(stack, 5_000)).toEqual([])
    expect(consumeSessionUndo(stack, 'u1', 6_000).entry).toBeUndefined()
  })
})
