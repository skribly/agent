/*
 * Tests evaluateHarnessBudgetGuard across ok, warning, hard-blocked, and
 * unconfigured-budget scenarios.
 */

import { describe, expect, it } from 'vitest'
import {
  evaluateHarnessBudgetGuard,
  formatHarnessHealthLine,
  isHarnessReady,
  summarizeHarnessHealth
} from '../src/main/services/harness-budget-guard'

describe('evaluateHarnessBudgetGuard', () => {
  it('allows under budget, warns at 80%+, and blocks when projected spend hits 100%', () => {
    const ok = evaluateHarnessBudgetGuard({ totalCostUsd: 3 }, { dailyBudgetUsd: 10, estimatedNextCostUsd: 2 })
    expect(ok.allowed).toBe(true)
    expect(ok.level).toBe('ok')
    expect(ok.utilizationPct).toBe(50)

    const warn = evaluateHarnessBudgetGuard({ totalCostUsd: 7.5 }, { dailyBudgetUsd: 10, estimatedNextCostUsd: 1 })
    expect(warn.allowed).toBe(true)
    expect(warn.level).toBe('warning')
    expect(warn.utilizationPct).toBe(85)

    const blocked = evaluateHarnessBudgetGuard({ totalCostUsd: 9.2 }, { dailyBudgetUsd: 10, estimatedNextCostUsd: 1 })
    expect(blocked.allowed).toBe(false)
    expect(blocked.level).toBe('blocked')
    expect(blocked.utilizationPct).toBe(102)

    const health = summarizeHarnessHealth(
      {
        sessions: [
          {
            id: 's1',
            agent: 'claude',
            model: 'claude-sonnet-4-6',
            folder: '/repo',
            status: 'running',
            startedAt: 0,
            updatedAt: 0,
            inputTokens: 0,
            outputTokens: 0,
            costUsd: 2,
            touchedFiles: ['a.ts']
          }
        ],
        conflicts: [{ folder: '/repo', file: 'a.ts', sessionIds: ['s1', 's2'] }],
        totalCostUsd: 2,
        runningCount: 1,
        waitingCount: 0
      },
      { dailyBudgetUsd: 10 }
    )
    expect(health.status).toBe('blocked')
    expect(health.canStartSession).toBe(false)
    expect(health.conflictCount).toBe(1)
    expect(formatHarnessHealthLine(health, 'pl')).toBe(
      '[BLOCKED] Harness: aktywni 1 · czeka 0 · konflikty 1 · budzet 20%'
    )
    expect(formatHarnessHealthLine(health, 'en')).toBe(
      '[BLOCKED] Harness: running 1 · waiting 0 · conflicts 1 · budget 20%'
    )
    expect(isHarnessReady(health)).toBe(false)
    expect(isHarnessReady({ ...health, status: 'healthy', canStartSession: true, conflictCount: 0 })).toBe(true)
  })
})
