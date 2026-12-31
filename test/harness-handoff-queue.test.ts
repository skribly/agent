/*
 * Tests createHarnessHandoffQueue idempotent enqueueing, FIFO agent-targeted
 * claiming, wildcard claiming, and completion state transitions.
 */

import { describe, expect, it } from 'vitest'
import { createHarnessHandoffQueue } from '../src/main/services/harness-handoff-queue'

describe('createHarnessHandoffQueue', () => {
  it('deduplicates by handoffId, claims in FIFO order per target agent, and records completion', () => {
    const queue = createHarnessHandoffQueue()

    const first = queue.enqueue({
      handoffId: 'ho-1',
      fromSessionId: 'sess-a',
      targetAgent: 'codex',
      issueKey: 'SKR-10',
      summary: 'Finish unit tests',
      touchedFiles: ['src/app.ts']
    })
    const duplicate = queue.enqueue({
      handoffId: 'ho-1',
      fromSessionId: 'sess-a',
      targetAgent: 'codex',
      summary: 'Duplicate ignored'
    })
    expect(duplicate).toBe(first)

    queue.enqueue({
      handoffId: 'ho-2',
      fromSessionId: 'sess-a',
      targetAgent: '*',
      summary: 'Run lint check'
    })

    expect(queue.listPending('claude')).toHaveLength(1)
    expect(queue.listPending('codex')).toHaveLength(2)

    const claimed = queue.claim('codex', 'sess-b')
    expect(claimed?.handoffId).toBe('ho-1')
    expect(claimed?.status).toBe('claimed')
    expect(claimed?.claimedBySessionId).toBe('sess-b')

    const completed = queue.complete('ho-1', 'All tests green')
    expect(completed?.status).toBe('completed')
    expect(completed?.completionNote).toBe('All tests green')
    expect(queue.complete('ho-1', 'Already done')).toBeNull()
  })
})
