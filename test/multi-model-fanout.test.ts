/*
 * Verifies multi-model fan-out planning including target deduplication, branch
 * and worktree naming, and max-target capping.
 */

import { describe, expect, it } from 'vitest'
import { planMultiModelFanout } from '../src/shared/multi-model-fanout'

describe('multi-model-fanout', () => {
  it('plans isolated branch and worktree specs per unique model target', () => {
    const plan = planMultiModelFanout({
      prompt: 'Implement rate limiting on login',
      baseBranch: 'develop',
      runId: 'Run #42',
      targets: [
        { provider: 'anthropic', model: 'claude-sonnet-4', effort: 'high' },
        { provider: 'anthropic', model: 'claude-sonnet-4', effort: 'high' },
        { provider: 'google', model: 'gemini-2.5-pro', label: 'Gemini Pro' }
      ]
    })

    expect(plan.branches).toHaveLength(2)
    expect(plan.truncatedCount).toBe(0)
    expect(plan.branches[0].branchName).toBe('fanout/run-42/1-anthropic-claude-sonnet-4-high')
    expect(plan.branches[1].title).toContain('[Gemini Pro]')
    expect(plan.branches[1].worktreeSlug).toBe('fanout-run-42-2-google-gemini-2-5-pro')
  })

  it('caps fan-out targets to maxTargets and reports truncated count', () => {
    const plan = planMultiModelFanout({
      prompt: 'Compare implementations',
      baseBranch: 'main',
      runId: 'abc',
      maxTargets: 2,
      targets: [
        { provider: 'a', model: 'm1' },
        { provider: 'b', model: 'm2' },
        { provider: 'c', model: 'm3' }
      ]
    })

    expect(plan.branches).toHaveLength(2)
    expect(plan.truncatedCount).toBe(1)
  })
})
