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

export interface HarnessHealthSummary {
  status: 'healthy' | 'degraded' | 'blocked'
  canStartSession: boolean
  runningCount: number
  waitingCount: number
  failedCount: number
  conflictCount: number
  budget: HarnessBudgetGuardDecision
}

export function summarizeHarnessHealth(
  snapshot: HarnessSnapshot,
  options: HarnessBudgetGuardOptions
): HarnessHealthSummary {
  let runningCount = 0
  let waitingCount = 0
  let failedCount = 0

  for (const session of snapshot.sessions) {
    if (session.status === 'running') runningCount += 1
    else if (session.status === 'waiting') waitingCount += 1
    else if (session.status === 'failed') failedCount += 1
  }

  const budget = evaluateHarnessBudgetGuard(snapshot, options)
  const conflictCount = snapshot.conflicts.length
  const status: HarnessHealthSummary['status'] =
    !budget.allowed || conflictCount > 0
      ? 'blocked'
      : budget.level === 'warning' || waitingCount > 0 || failedCount > 0
        ? 'degraded'
        : 'healthy'

  return {
    status,
    canStartSession: budget.allowed && conflictCount === 0,
    runningCount,
    waitingCount,
    failedCount,
    conflictCount,
    budget
  }
}

export function formatHarnessHealthLine(health: HarnessHealthSummary, locale: 'pl' | 'en' = 'en'): string {
  const tag = `[${health.status.toUpperCase()}]`
  if (locale === 'pl') {
    return `${tag} Harness: aktywni ${health.runningCount} · czeka ${health.waitingCount} · konflikty ${health.conflictCount} · budzet ${health.budget.utilizationPct}%`
  }
  return `${tag} Harness: running ${health.runningCount} · waiting ${health.waitingCount} · conflicts ${health.conflictCount} · budget ${health.budget.utilizationPct}%`
}

export function isHarnessReady(health: HarnessHealthSummary): boolean {
  return health.status === 'healthy' && health.canStartSession
}
