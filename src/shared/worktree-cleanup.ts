/*
 * Plans safe cleanup of agent git worktrees, identifying merged or idle
 * worktrees eligible for removal while protecting dirty or active sessions.
 */

export interface AgentWorktreeInfo {
  path: string
  branch: string
  isMainCheckout: boolean
  dirty: boolean
  mergedIntoBase: boolean
  activeSessionId?: string
  lastActivityAt: number
}

export interface WorktreeCleanupDecision {
  path: string
  branch: string
  action: 'remove' | 'keep'
  reason:
    'main_checkout' | 'active_session' | 'dirty_uncommitted' | 'merged_and_clean' | 'stale_clean' | 'unmerged_recent'
}

const DEFAULT_STALE_MS = 7 * 86_400_000

export function planWorktreeCleanup(
  worktrees: readonly AgentWorktreeInfo[],
  options?: { now?: number; staleMs?: number }
): WorktreeCleanupDecision[] {
  const now = options?.now ?? Date.now()
  const staleMs = Math.max(3_600_000, options?.staleMs ?? DEFAULT_STALE_MS)
  const decisions: WorktreeCleanupDecision[] = []

  for (const wt of worktrees) {
    if (wt.isMainCheckout) {
      decisions.push({ path: wt.path, branch: wt.branch, action: 'keep', reason: 'main_checkout' })
      continue
    }
    if (wt.activeSessionId) {
      decisions.push({ path: wt.path, branch: wt.branch, action: 'keep', reason: 'active_session' })
      continue
    }
    if (wt.dirty) {
      decisions.push({
        path: wt.path,
        branch: wt.branch,
        action: 'keep',
        reason: 'dirty_uncommitted'
      })
      continue
    }
    if (wt.mergedIntoBase) {
      decisions.push({
        path: wt.path,
        branch: wt.branch,
        action: 'remove',
        reason: 'merged_and_clean'
      })
      continue
    }
    if (now - wt.lastActivityAt >= staleMs) {
      decisions.push({ path: wt.path, branch: wt.branch, action: 'remove', reason: 'stale_clean' })
      continue
    }
    decisions.push({ path: wt.path, branch: wt.branch, action: 'keep', reason: 'unmerged_recent' })
  }

  return decisions
}
