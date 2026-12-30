/*
 * Verifies planning session-row file drops including path deduplication and
 * ignoring empty or duplicate-only drops.
 */

import { describe, expect, it } from 'vitest'
import { planSessionRowFileDrop } from '../src/shared/session-row-drop'

describe('session-row-drop', () => {
  it('opens the target session and merges new deduplicated attachment paths', () => {
    const plan = planSessionRowFileDrop(
      's-42',
      ['/tmp/existing.png'],
      ['/tmp/existing.png', '/tmp/new.log', '/tmp/new.log']
    )

    expect(plan).toEqual({
      openSessionId: 's-42',
      addedPaths: ['/tmp/new.log'],
      mergedAttachments: ['/tmp/existing.png', '/tmp/new.log']
    })
  })

  it('returns undefined when no new paths are dropped', () => {
    expect(planSessionRowFileDrop('s-42', ['/tmp/a.txt'], ['/tmp/a.txt', '  '])).toBeUndefined()
  })
})
