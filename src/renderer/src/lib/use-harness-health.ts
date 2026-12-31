/*
 * Queries HARNESS_IPC_CHANNELS.getHealth from the renderer and refreshes the
 * combined harness readiness summary (`healthy`, `degraded`, `blocked`) on live
 * `statusChanged` broadcasts, returning null safely outside Electron.
 */

import { useEffect, useState } from 'react'
import { HARNESS_IPC_CHANNELS, type HarnessBudgetCheckRequest } from '@shared/harness-ipc'
import type { RendererBudgetDecision } from './use-harness-budget-guard'
import type { HarnessRendererClient } from './use-harness-status'

export interface RendererHarnessHealth {
  status: 'healthy' | 'degraded' | 'blocked'
  canStartSession: boolean
  runningCount: number
  waitingCount: number
  failedCount: number
  conflictCount: number
  budget: RendererBudgetDecision
}

export interface HarnessHealthOptions {
  estimatedNextCostUsd?: number
  client?: HarnessRendererClient | null
}

export function useHarnessHealth(options: HarnessHealthOptions): RendererHarnessHealth | null {
  const [health, setHealth] = useState<RendererHarnessHealth | null>(null)

  useEffect(() => {
    const client = options.client
    if (!client) return undefined

    let active = true
    const load = () => {
      void client
        .invoke<HarnessBudgetCheckRequest | undefined, RendererHarnessHealth>(
          HARNESS_IPC_CHANNELS.getHealth,
          options.estimatedNextCostUsd !== undefined
            ? { estimatedNextCostUsd: options.estimatedNextCostUsd }
            : undefined
        )
        .then((res) => {
          if (active && res && typeof res.canStartSession === 'boolean') setHealth(res)
          return undefined
        })
        .catch(() => undefined)
    }

    load()
    const unsubscribe = client.subscribe(HARNESS_IPC_CHANNELS.statusChanged, () => {
      load()
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [options.client, options.estimatedNextCostUsd])

  return health
}
