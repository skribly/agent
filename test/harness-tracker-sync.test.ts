/*
 * Verifies attachHarnessTrackerSync: syncing only issue-linked sessions,
 * deduplicating identical snapshots, and stopping cleanly on unsubscribe.
 */

import { describe, expect, it } from 'vitest'
import { createObservableHarnessRuntime } from '../src/main/services/harness-events'
import { attachHarnessTrackerSync, type TrackerSyncedSession } from '../src/main/services/harness-tracker-sync'

describe('harness-tracker-sync', () => {
  it('syncs issue-linked sessions on change and skips unlinked or unchanged sessions', () => {
    const runtime = createObservableHarnessRuntime({ now: () => 1_000 })
    const sent: TrackerSyncedSession[] = []
    const detach = attachHarnessTrackerSync(runtime, {
      pushSession(payload) {
        sent.push(payload)
      }
    })

    runtime.registerSession({ id: 'no-issue', agent: 'claude', model: 'sonnet', folder: '/repo' })
    expect(sent).toHaveLength(0)

    runtime.registerSession({
      id: 's1',
      agent: 'claude',
      model: 'sonnet',
      folder: '/repo',
      issueKey: 'TRK-77'
    })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ sessionId: 's1', issueKey: 'TRK-77', status: 'running' })

    runtime.updateStatus('s1', 'running')
    expect(sent).toHaveLength(1)

    runtime.recordUsage('s1', 500, 200, 0.01)
    expect(sent).toHaveLength(2)
    expect(sent[1]?.totalTokens).toBe(700)

    detach()
    runtime.updateStatus('s1', 'finished')
    expect(sent).toHaveLength(2)
  })
})
