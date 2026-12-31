/*
 * Queries HARNESS_IPC_CHANNELS.checkBudget from the renderer and refreshes
 * the budget guard decision whenever live harness status updates arrive,
 * returning null safely outside Electron or before hydration.
 */

import { useEffect, useState } from 'react'
import { HARNESS_IPC_CHANNELS, type HarnessBudgetCheckRequest } from '@shared/harness-ipc'
import type { HarnessRendererClient } from './use-harness-status'

export interface RendererBudgetDecision {
  allowed: boolean
  level: 'ok' | 'warning' | 'blocked'
  spentUsd: number
  projectedUsd: number
  remainingUsd: number
  utilizationPct: number
  reason: string
}

export interface HarnessBudgetGuardOptions {
  estimatedNextCostUsd?: number
  client?: HarnessRendererClient | null
}

export function useHarnessBudgetGuard(options: HarnessBudgetGuardOptions): RendererBudgetDecision | null {
  const [decision, setDecision] = useState<RendererBudgetDecision | null>(null)

  useEffect(() => {
    const client = options.client
    if (!client) return undefined

    let active = true
    const check = () => {
      void client
        .invoke<HarnessBudgetCheckRequest | undefined, RendererBudgetDecision>(
          HARNESS_IPC_CHANNELS.checkBudget,
          options.estimatedNextCostUsd !== undefined
            ? { estimatedNextCostUsd: options.estimatedNextCostUsd }
            : undefined
        )
        .then((res) => {
          if (active && res && typeof res.allowed === 'boolean') setDecision(res)
          return undefined
        })
        .catch(() => undefined)
    }

    check()
    const unsubscribe = client.subscribe(HARNESS_IPC_CHANNELS.statusChanged, () => {
      check()
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [options.client, options.estimatedNextCostUsd])

  return decision
}
