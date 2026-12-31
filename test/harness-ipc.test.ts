/*
 * Tests registerHarnessIpc handlers (getStatus, getDigest, getSnapshot),
 * live status broadcast propagation, and full handler/listener cleanup on dispose.
 */

import { describe, expect, it, vi } from 'vitest'
import { createHarnessBootstrap } from '../src/main/services/harness-bootstrap'
import { registerHarnessIpc, type HarnessIpcAdapter } from '../src/main/services/harness-ipc'
import { HARNESS_IPC_CHANNELS } from '../src/shared/harness-ipc'
import type { HarnessStatusViewModel } from '../src/shared/harness-status-view'

describe('registerHarnessIpc', () => {
  it('serves status, digest, and snapshot handlers, broadcasts updates, and cleans up on dispose', async () => {
    const handlers = new Map<string, (req: unknown) => unknown>()
    const broadcast = vi.fn<(channel: string, payload: HarnessStatusViewModel) => void>()

    const ipc: HarnessIpcAdapter = {
      handle(channel, handler) {
        handlers.set(channel, handler as (req: unknown) => unknown)
        return () => {
          handlers.delete(channel)
        }
      },
      broadcast
    }

    const bootstrap = createHarnessBootstrap({ runtime: { dailyBudgetUsd: 20 }, locale: 'pl' })
    const disposeIpc = registerHarnessIpc(bootstrap, ipc, { locale: 'pl' })

    bootstrap.runtime.registerSession({
      id: 'sess-ipc-1',
      agent: 'claude',
      model: 'claude-sonnet-4-6',
      folder: '/repo',
      issueKey: 'SKR-77'
    })

    expect(broadcast).toHaveBeenCalledTimes(1)
    expect(broadcast.mock.calls[0]?.[0]).toBe(HARNESS_IPC_CHANNELS.statusChanged)

    const status = (await handlers.get(HARNESS_IPC_CHANNELS.getStatus)?.({ locale: 'pl' })) as HarnessStatusViewModel
    expect(status.pills.some((p) => p.id === 'running' && p.label === 'Aktywne: 1')).toBe(true)

    const digest = (await handlers.get(HARNESS_IPC_CHANNELS.getDigest)?.({
      date: '2026-12-31',
      locale: 'pl'
    })) as { linkedIssues: string[] }
    expect(digest.linkedIssues).toEqual(['SKR-77'])

    const snapshot = (await handlers.get(HARNESS_IPC_CHANNELS.getSnapshot)?.(undefined)) as { sessions: unknown[] }
    expect(snapshot.sessions).toHaveLength(1)

    const queued = (await handlers.get(HARNESS_IPC_CHANNELS.enqueueHandoff)?.({
      handoffId: 'ho-ipc-1',
      fromSessionId: 'sess-ipc-1',
      targetAgent: 'codex',
      summary: 'Verify build'
    })) as { handoffId: string }
    expect(queued.handoffId).toBe('ho-ipc-1')

    const pending = (await handlers.get(HARNESS_IPC_CHANNELS.listPendingHandoffs)?.({
      targetAgent: 'codex'
    })) as Array<{
      handoffId: string
    }>
    expect(pending).toHaveLength(1)

    const claimed = (await handlers.get(HARNESS_IPC_CHANNELS.claimHandoff)?.({
      targetAgent: 'codex',
      claimingSessionId: 'sess-ipc-2'
    })) as { status: string }
    expect(claimed.status).toBe('claimed')

    const completed = (await handlers.get(HARNESS_IPC_CHANNELS.completeHandoff)?.({
      handoffId: 'ho-ipc-1',
      completionNote: 'Build green'
    })) as { status: string }
    expect(completed.status).toBe('completed')

    const budget = (await handlers.get(HARNESS_IPC_CHANNELS.checkBudget)?.({
      estimatedNextCostUsd: 25
    })) as { allowed: boolean; level: string }
    expect(budget.allowed).toBe(false)
    expect(budget.level).toBe('blocked')

    const health = (await handlers.get(HARNESS_IPC_CHANNELS.getHealth)?.({
      estimatedNextCostUsd: 1
    })) as { status: string; canStartSession: boolean }
    expect(health.status).toBe('healthy')
    expect(health.canStartSession).toBe(true)

    disposeIpc()
    expect(handlers.size).toBe(0)

    bootstrap.runtime.updateStatus('sess-ipc-1', 'finished')
    expect(broadcast).toHaveBeenCalledTimes(1)
    bootstrap.dispose()
  })
})
