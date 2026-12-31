/*
 * Tests the composed main-process HarnessBootstrap controller covering live
 * status pushes, Tracker sync forwarding, daily digest output, and disposal.
 */

import { describe, expect, it, vi } from 'vitest'
import { createHarnessBootstrap } from '../src/main/services/harness-bootstrap'
import type { TrackerSyncedSession } from '../src/main/services/harness-tracker-sync'
import type { HarnessStatusViewModel } from '../src/shared/harness-status-view'

describe('createHarnessBootstrap', () => {
  it('pushes live status views, syncs Tracker issues, builds digests, and stops on dispose', () => {
    const pushSession = vi.fn<(payload: TrackerSyncedSession) => void>()
    const statuses: HarnessStatusViewModel[] = []

    const controller = createHarnessBootstrap({
      runtime: { dailyBudgetUsd: 10 },
      tracker: { pushSession },
      locale: 'pl',
      onStatusChange: (view) => {
        statuses.push(view)
      }
    })

    controller.runtime.registerSession({
      id: 'sess-1',
      agent: 'claude',
      model: 'claude-sonnet-4-6',
      folder: '/repo',
      issueKey: 'SKR-42'
    })
    controller.runtime.registerSession({
      id: 'sess-2',
      agent: 'codex',
      model: 'gpt-5',
      folder: '/repo'
    })
    controller.runtime.recordFileTouch('sess-1', 'src/app.ts')
    controller.runtime.recordFileTouch('sess-2', 'src/app.ts')
    controller.runtime.recordUsage('sess-1', 1000, 500, 2.5)

    expect(pushSession).toHaveBeenCalled()
    expect(statuses.at(-1)?.tone).toBe('danger')
    expect(controller.getStatusView('pl').pills.some((p) => p.id === 'conflicts')).toBe(true)

    const digest = controller.getDailyDigest('2026-12-31', 'pl')
    expect(digest.running).toBe(2)
    expect(digest.conflictCount).toBe(1)
    expect(digest.linkedIssues).toEqual(['SKR-42'])

    const countBeforeDispose = statuses.length
    const syncsBeforeDispose = pushSession.mock.calls.length
    controller.dispose()

    controller.runtime.updateStatus('sess-1', 'finished')
    expect(statuses.length).toBe(countBeforeDispose)
    expect(pushSession.mock.calls.length).toBe(syncsBeforeDispose)
  })
})
