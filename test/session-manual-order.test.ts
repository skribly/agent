/*
 * Verifies manual drag-and-drop reordering of sessions, merging new sessions
 * above saved order, and pruning stale deleted session IDs.
 */

import { describe, expect, it } from 'vitest'
import { applyManualSessionOrder, pruneManualSessionOrder, reorderSessionIds } from '../src/shared/session-manual-order'

describe('session-manual-order', () => {
  it('reorders session IDs cleanly and preserves saved order with new sessions on top', () => {
    const moved = reorderSessionIds(['s1', 's2', 's3'], 's3', 's1')
    expect(moved).toEqual(['s3', 's1', 's2'])

    const ordered = applyManualSessionOrder([{ id: 's1' }, { id: 's2' }, { id: 's3' }, { id: 's4' }], moved)
    expect(ordered.map((s) => s.id)).toEqual(['s4', 's3', 's1', 's2'])
  })

  it('prunes removed session IDs and deduplicates saved order', () => {
    expect(pruneManualSessionOrder(['s3', 'gone', 's1', 's3'], ['s1', 's3'])).toEqual(['s3', 's1'])
  })
})
