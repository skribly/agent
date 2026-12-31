/*
 * Renders a compact harness readiness status pill (`Gotowy` / `Uwaga` / `Zablokowany`
 * or `Ready` / `Degraded` / `Blocked`) from `useHarnessHealth`, exposing `data-can-start`
 * so the renderer shell shows whether new agent sessions can start safely.
 */

import { useHarnessHealth, type RendererHarnessHealth } from '../lib/use-harness-health'
import type { HarnessRendererClient } from '../lib/use-harness-status'

export function HarnessHealthPill({
  locale = 'en',
  client = null,
  estimatedNextCostUsd = 0,
  initialHealth = null
}: {
  locale?: 'pl' | 'en'
  client?: HarnessRendererClient | null
  estimatedNextCostUsd?: number
  initialHealth?: RendererHarnessHealth | null
}) {
  const live = useHarnessHealth({ estimatedNextCostUsd, client })
  const health = live ?? initialHealth
  if (!health) return null

  const isPl = locale === 'pl'
  const label =
    health.status === 'blocked'
      ? isPl
        ? 'Zablokowany'
        : 'Blocked'
      : health.status === 'degraded'
        ? isPl
          ? 'Uwaga'
          : 'Degraded'
        : isPl
          ? 'Gotowy'
          : 'Ready'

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
