/*
 * Provides an idempotent, deterministic multi-agent handoff queue for the
 * Skribly Agent main process: supports enqueueing structured handoffs, claiming
 * by target agent (or any worker), completing with summaries, and listing
 * pending work in FIFO order.
 */

export interface HandoffQueueItem {
  handoffId: string
  fromSessionId: string
  targetAgent: string
  issueKey?: string
  summary: string
  touchedFiles: string[]
  createdAtMs: number
  status: 'pending' | 'claimed' | 'completed'
  claimedBySessionId?: string
  completionNote?: string
}

export interface EnqueueHandoffInput {
  handoffId: string
  fromSessionId: string
  targetAgent: string
  issueKey?: string
  summary: string
  touchedFiles?: readonly string[]
  createdAtMs?: number
}

export interface HarnessHandoffQueue {
  enqueue(input: EnqueueHandoffInput): HandoffQueueItem
  claim(targetAgent: string, claimingSessionId: string): HandoffQueueItem | null
  complete(handoffId: string, completionNote: string): HandoffQueueItem | null
  listPending(targetAgent?: string): HandoffQueueItem[]
  get(handoffId: string): HandoffQueueItem | undefined
}

export function createHarnessHandoffQueue(): HarnessHandoffQueue {
  const items = new Map<string, HandoffQueueItem>()
  const order: string[] = []

  return {
    enqueue(input) {
      const existing = items.get(input.handoffId)
      if (existing) return existing

      const created: HandoffQueueItem = {
        handoffId: input.handoffId,
        fromSessionId: input.fromSessionId,
        targetAgent: input.targetAgent,
        issueKey: input.issueKey,
        summary: input.summary,
        touchedFiles: [...(input.touchedFiles ?? [])],
        createdAtMs: input.createdAtMs ?? Date.now(),
        status: 'pending'
      }
      items.set(created.handoffId, created)
      order.push(created.handoffId)
      return created
    },

    claim(targetAgent, claimingSessionId) {
      for (const id of order) {
        const item = items.get(id)
        if (!item || item.status !== 'pending') continue
        if (item.targetAgent !== '*' && item.targetAgent !== targetAgent) continue
        item.status = 'claimed'
        item.claimedBySessionId = claimingSessionId
        return item
      }
      return null
    },

    complete(handoffId, completionNote) {
      const item = items.get(handoffId)
      if (!item || item.status === 'completed') return null
      item.status = 'completed'
      item.completionNote = completionNote
      return item
    },

    listPending(targetAgent) {
      const pending: HandoffQueueItem[] = []
      for (const id of order) {
        const item = items.get(id)
        if (!item || item.status !== 'pending') continue
        if (targetAgent && item.targetAgent !== '*' && item.targetAgent !== targetAgent) continue
        pending.push(item)
      }
      return pending
    },

    get(handoffId) {
      return items.get(handoffId)
    }
  }
}
