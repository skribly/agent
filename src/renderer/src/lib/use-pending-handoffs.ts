/*
 * Subscribes a renderer component to pending multi-agent handoffs via
 * HarnessRendererClient, hydrating from HARNESS_IPC_CHANNELS.listPendingHandoffs
 * and refreshing whenever live harness status changes arrive.
 */

import { useEffect, useState } from 'react'
import { HARNESS_IPC_CHANNELS, type HarnessListHandoffsRequest } from '@shared/harness-ipc'
import type { HandoffBarItem } from '../components/HandoffQueueBar'
import type { HarnessRendererClient } from './use-harness-status'

const EMPTY_ITEMS: readonly HandoffBarItem[] = []

export function usePendingHandoffs(options: {
  client?: HarnessRendererClient | null
  targetAgent?: string
}): readonly HandoffBarItem[] {
  const [items, setItems] = useState<readonly HandoffBarItem[]>(EMPTY_ITEMS)

  useEffect(() => {
    const client = options.client
    if (!client) return undefined

    let active = true
    const refresh = () => {
      void client
        .invoke<HarnessListHandoffsRequest | undefined, HandoffBarItem[]>(
          HARNESS_IPC_CHANNELS.listPendingHandoffs,
          options.targetAgent ? { targetAgent: options.targetAgent } : undefined
        )
        .then((rows) => {
          if (active && Array.isArray(rows)) setItems(rows)
          return undefined
        })
        .catch(() => undefined)
    }

    refresh()
    const unsubscribe = client.subscribe(HARNESS_IPC_CHANNELS.statusChanged, () => {
      refresh()
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [options.client, options.targetAgent])

  return items
}
