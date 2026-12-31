/*
 * Renders a compact harness readiness status pill (`Gotowy` / `Uwaga` / `Zablokowany`)
 * from `useHarnessHealth`, exposing `data-can-start`
 * so the renderer shell shows whether new agent sessions can start safely.
 */

import { useHarnessHealth, type RendererHarnessHealth } from '../lib/use-harness-health'
import type { HarnessRendererClient } from '../lib/use-harness-status'

export function HarnessHealthPill({
  client = null,
  estimatedNextCostUsd = 0,
  initialHealth = null
}: {
  client?: HarnessRendererClient | null
  estimatedNextCostUsd?: number
  initialHealth?: RendererHarnessHealth | null
}) {
  const live = useHarnessHealth({ estimatedNextCostUsd, client })
  const health = live ?? initialHealth
  if (!health) return null

  const label = health.status === 'blocked' ? 'Zablokowany' : health.status === 'degraded' ? 'Uwaga' : 'Gotowy'

  return (
    <output
      aria-label={label}
      data-health-status={health.status}
      data-can-start={String(health.canStartSession)}
      className={`harness-health-pill harness-health-${health.status}`}
    >
      {label}
    </output>
  )
}
