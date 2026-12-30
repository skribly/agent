/*
 * Verifies moving an existing thread between active projects while preserving
 * messages and rejecting archived or same-project targets.
 */

import { describe, expect, it } from 'vitest'
import { moveThreadBetweenProjects, type MoveableThread } from '../src/shared/thread-project-move'

describe('thread-project-move', () => {
  it('moves a thread to another active project and rejects archived or same targets', () => {
    const thread: MoveableThread = { id: 't1', projectId: 'p1', messages: ['m1', 'm2'] }

    expect(moveThreadBetweenProjects(thread, { id: 'p3', archived: true })).toEqual({
      ok: false,
      reason: 'target-archived'
    })
    expect(moveThreadBetweenProjects(thread, { id: 'p1' })).toEqual({
      ok: false,
      reason: 'same-project'
    })

    const moved = moveThreadBetweenProjects(thread, { id: 'p2' }, 2_000)
    if (!moved.ok) throw new Error('expected move to succeed')
    expect(moved.thread.projectId).toBe('p2')
    expect(moved.thread.messages).toEqual(['m1', 'm2'])
    expect(moved.thread.movedAt).toBe(2_000)
  })
})
