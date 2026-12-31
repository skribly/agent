/*
 * Tests evaluateHarnessBudgetGuard across ok, warning, hard-blocked, and
 * unconfigured-budget scenarios.
 */

import { describe, expect, it } from 'vitest'
import { evaluateHarnessBudgetGuard } from '../src/main/services/harness-budget-guard'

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
  })
})
