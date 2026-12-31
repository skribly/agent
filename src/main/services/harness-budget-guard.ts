/*
 * Evaluates multi-agent harness USD spend against a configured daily budget
 * with configurable warning and hard-block thresholds before starting new
 * sessions.
 */

import type { HarnessSnapshot } from './harness-runtime'

export interface HarnessBudgetGuardOptions {
  dailyBudgetUsd: number
  estimatedNextCostUsd?: number
  warnAtPct?: number
  blockAtPct?: number
}

export interface HarnessBudgetGuardDecision {
  allowed: boolean
  level: 'ok' | 'warning' | 'blocked'
  spentUsd: number
  projectedUsd: number
  remainingUsd: number
  utilizationPct: number
  reason: string
}

export function evaluateHarnessBudgetGuard(
  snapshot: Pick<HarnessSnapshot, 'totalCostUsd'>,
  options: HarnessBudgetGuardOptions
): HarnessBudgetGuardDecision {
  const budget = Math.max(0, options.dailyBudgetUsd)
  const spent = Math.max(0, snapshot.totalCostUsd)
  const next = Math.max(0, options.estimatedNextCostUsd ?? 0)
  const projected = spent + next
  const warnPct = Math.max(1, options.warnAtPct ?? 80)
  const blockPct = Math.max(warnPct, options.blockAtPct ?? 100)

  if (budget === 0) {
    return {
      allowed: true,
      level: 'ok',
      spentUsd: Number(spent.toFixed(4)),
      projectedUsd: Number(projected.toFixed(4)),
      remainingUsd: 0,
      utilizationPct: 0,
      reason: 'No daily budget limit configured'
    }
  }

  const utilizationPct = Math.round((projected / budget) * 100)
  const remainingUsd = Number(Math.max(0, budget - spent).toFixed(4))

  if (utilizationPct >= blockPct) {
    return {
      allowed: false,
      level: 'blocked',
      spentUsd: Number(spent.toFixed(4)),
      projectedUsd: Number(projected.toFixed(4)),
      remainingUsd,
      utilizationPct,
      reason: `Projected spend ($${projected.toFixed(2)}) reaches ${utilizationPct}% of $${budget.toFixed(2)} daily budget`
    }
  }

  if (utilizationPct >= warnPct) {
    return {
      allowed: true,
      level: 'warning',
      spentUsd: Number(spent.toFixed(4)),
      projectedUsd: Number(projected.toFixed(4)),
      remainingUsd,
      utilizationPct,
      reason: `Projected spend ($${projected.toFixed(2)}) reaches warning threshold (${utilizationPct}%)`
    }
  }

  return {
    allowed: true,
    level: 'ok',
    spentUsd: Number(spent.toFixed(4)),
    projectedUsd: Number(projected.toFixed(4)),
    remainingUsd,
    utilizationPct,
    reason: 'Within daily budget'
  }
}
