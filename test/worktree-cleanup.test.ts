/*
 * Verifies safe git worktree cleanup planning: protecting main checkouts,
 * active sessions, and dirty worktrees while removing merged or stale clean ones.
 */

import { describe, expect, it } from 'vitest'
import { planWorktreeCleanup } from '../src/shared/worktree-cleanup'

const DAY = 86_400_000

describe('worktree-cleanup', () => {
  it('removes merged and stale clean worktrees while protecting main, active, and dirty ones', () => {
    const now = 20 * DAY
    const decisions = planWorktreeCleanup(
      [
        {
          path: '/repo',
          branch: 'develop',
          isMainCheckout: true,
          dirty: false,
          mergedIntoBase: true,
          lastActivityAt: 0
        },
        {
          path: '/wt/active',
          branch: 'feat/a',
          isMainCheckout: false,
          dirty: false,
          mergedIntoBase: true,
          activeSessionId: 's1',
          lastActivityAt: now
        },
        {
          path: '/wt/dirty',
          branch: 'feat/b',
          isMainCheckout: false,
          dirty: true,
          mergedIntoBase: true,
          lastActivityAt: 0
        },
        {
          path: '/wt/merged',
          branch: 'feat/c',
          isMainCheckout: false,
          dirty: false,
          mergedIntoBase: true,
          lastActivityAt: now - DAY
        },
        {
          path: '/wt/stale',
          branch: 'feat/d',
          isMainCheckout: false,
          dirty: false,
          mergedIntoBase: false,
          lastActivityAt: now - 10 * DAY
        },
        {
          path: '/wt/fresh',
          branch: 'feat/e',
          isMainCheckout: false,
          dirty: false,
          mergedIntoBase: false,
          lastActivityAt: now - DAY
        }
      ],
      { now, staleMs: 7 * DAY }
    )

    expect(decisions.map((d) => [d.branch, d.action, d.reason])).toEqual([
      ['develop', 'keep', 'main_checkout'],
      ['feat/a', 'keep', 'active_session'],
      ['feat/b', 'keep', 'dirty_uncommitted'],
      ['feat/c', 'remove', 'merged_and_clean'],
      ['feat/d', 'remove', 'stale_clean'],
      ['feat/e', 'keep', 'unmerged_recent']
    ])
  })
})
