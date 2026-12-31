/*
 * Registers typed Electron IPC handlers and live status broadcasts for a
 * HarnessBootstrap controller, exposing status views, daily digests, and raw
 * snapshots while guaranteeing clean handler removal on dispose.
 */

import {
  HARNESS_IPC_CHANNELS,
  type HarnessBudgetCheckRequest,
  type HarnessClaimHandoffRequest,
  type HarnessCompleteHandoffRequest,
  type HarnessDigestRequest,
  type HarnessListHandoffsRequest,
  type HarnessStatusRequest
} from '../../shared/harness-ipc'
import type { HarnessStatusViewModel } from '../../shared/harness-status-view'
import type { HarnessBootstrap } from './harness-bootstrap'
import type { HarnessBudgetGuardDecision, HarnessHealthSummary } from './harness-budget-guard'
import type { EnqueueHandoffInput, HandoffQueueItem } from './harness-handoff-queue'

export interface HarnessIpcAdapter {
  handle<TReq, TRes>(channel: string, handler: (request: TReq) => TRes | Promise<TRes>): () => void
  broadcast(channel: string, payload: HarnessStatusViewModel): void
}

export function registerHarnessIpc(
  bootstrap: HarnessBootstrap,
  ipc: HarnessIpcAdapter,
  options?: { locale?: 'pl' | 'en' }
): () => void {
  const defaultLocale = options?.locale ?? 'en'
  const cleanups: Array<() => void> = []

  cleanups.push(
    ipc.handle<HarnessStatusRequest | undefined, HarnessStatusViewModel>(HARNESS_IPC_CHANNELS.getStatus, (req) =>
      bootstrap.getStatusView(req?.locale ?? defaultLocale)
    )
  )

  cleanups.push(
    ipc.handle<HarnessDigestRequest, ReturnType<HarnessBootstrap['getDailyDigest']>>(
      HARNESS_IPC_CHANNELS.getDigest,
      (req) => bootstrap.getDailyDigest(req.date, req.locale ?? defaultLocale)
    )
  )

  cleanups.push(
    ipc.handle<void, ReturnType<HarnessBootstrap['runtime']['getSnapshot']>>(HARNESS_IPC_CHANNELS.getSnapshot, () =>
      bootstrap.runtime.getSnapshot()
    )
  )

  cleanups.push(
    ipc.handle<EnqueueHandoffInput, HandoffQueueItem>(HARNESS_IPC_CHANNELS.enqueueHandoff, (req) =>
      bootstrap.handoffs.enqueue(req)
    )
  )

  cleanups.push(
    ipc.handle<HarnessClaimHandoffRequest, HandoffQueueItem | null>(HARNESS_IPC_CHANNELS.claimHandoff, (req) =>
      bootstrap.handoffs.claim(req.targetAgent, req.claimingSessionId)
    )
  )

  cleanups.push(
    ipc.handle<HarnessCompleteHandoffRequest, HandoffQueueItem | null>(HARNESS_IPC_CHANNELS.completeHandoff, (req) =>
      bootstrap.handoffs.complete(req.handoffId, req.completionNote)
    )
  )

  cleanups.push(
    ipc.handle<HarnessListHandoffsRequest | undefined, HandoffQueueItem[]>(
      HARNESS_IPC_CHANNELS.listPendingHandoffs,
      (req) => bootstrap.handoffs.listPending(req?.targetAgent)
    )
  )

  cleanups.push(
    ipc.handle<HarnessBudgetCheckRequest | undefined, HarnessBudgetGuardDecision>(
      HARNESS_IPC_CHANNELS.checkBudget,
      (req) => bootstrap.checkBudget(req?.estimatedNextCostUsd)
    )
  )

  cleanups.push(
    ipc.handle<HarnessBudgetCheckRequest | undefined, HarnessHealthSummary>(HARNESS_IPC_CHANNELS.getHealth, (req) =>
      bootstrap.getHealth(req?.estimatedNextCostUsd)
    )
  )

  cleanups.push(
    bootstrap.runtime.subscribe((event) => {
      if (event.type !== 'snapshot') return
      ipc.broadcast(HARNESS_IPC_CHANNELS.statusChanged, bootstrap.getStatusView(defaultLocale))
    })
  )

  return () => {
    for (const cleanup of cleanups.splice(0)) {
      cleanup()
    }
  }
}
