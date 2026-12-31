/*
 * Defines typed IPC channel names and request/payload contracts shared between
 * the Electron main-process HarnessBootstrap controller and the renderer UI.
 */

export const HARNESS_IPC_CHANNELS = {
  getStatus: 'harness:get-status',
  getDigest: 'harness:get-digest',
  getSnapshot: 'harness:get-snapshot',
  statusChanged: 'harness:status-changed',
  enqueueHandoff: 'harness:enqueue-handoff',
  claimHandoff: 'harness:claim-handoff',
  completeHandoff: 'harness:complete-handoff',
  listPendingHandoffs: 'harness:list-pending-handoffs',
  checkBudget: 'harness:check-budget',
  getHealth: 'harness:get-health'
} as const

export interface HarnessBudgetCheckRequest {
  estimatedNextCostUsd?: number
}

export interface HarnessStatusRequest {
  locale?: 'pl' | 'en'
}

export interface HarnessDigestRequest {
  date: string
  locale?: 'pl' | 'en'
}

export interface HarnessClaimHandoffRequest {
  targetAgent: string
  claimingSessionId: string
}

export interface HarnessCompleteHandoffRequest {
  handoffId: string
  completionNote: string
}

export interface HarnessListHandoffsRequest {
  targetAgent?: string
}
