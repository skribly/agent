/*
 * Renders a compact warning or hard-block budget banner in the Electron
 * renderer whenever useHarnessBudgetGuard reports `warning` or `blocked`,
 * staying completely hidden when spend is within daily limits.
 */

import { useHarnessBudgetGuard, type RendererBudgetDecision } from '../lib/use-harness-budget-guard'
import type { HarnessRendererClient } from '../lib/use-harness-status'

export function HarnessBudgetBanner({
  client = null,
  estimatedNextCostUsd = 0,
  initialDecision = null
}: {
  client?: HarnessRendererClient | null
  estimatedNextCostUsd?: number
  initialDecision?: RendererBudgetDecision | null
}) {
  const live = useHarnessBudgetGuard({ estimatedNextCostUsd, client })
  const decision = live ?? initialDecision
  if (!decision || decision.level === 'ok') return null

  const label =
    decision.level === 'blocked'
      ? `Budżet dzienny zablokowany (${decision.utilizationPct}%)`
      : `Ostrzeżenie budżetu (${decision.utilizationPct}%)`

  return (
    <output
      aria-label={label}
      data-budget-level={decision.level}
      className={`harness-budget-banner harness-budget-${decision.level}`}
      title={decision.reason}
    >
      {label}
    </output>
  )
}
