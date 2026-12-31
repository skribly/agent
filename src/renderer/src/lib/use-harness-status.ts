/*
 * Bridges live Electron main-process HarnessStatusViewModel IPC updates into
 * renderer components with automatic fallback to local terminal counts when
 * IPC is unavailable or still hydrating.
 */

import { useEffect, useState } from 'react'
import { HARNESS_IPC_CHANNELS, type HarnessStatusRequest } from '@shared/harness-ipc'
import {
  buildHarnessStatusView,
  type HarnessStatusInput,
  type HarnessStatusViewModel
} from '@shared/harness-status-view'

export interface HarnessRendererClient {
  invoke<TReq, TRes>(channel: string, request?: TReq): Promise<TRes>
  subscribe(channel: string, listener: (payload: HarnessStatusViewModel) => void): () => void
}

export function useHarnessStatus(options: {
  fallback: HarnessStatusInput
  locale?: 'pl' | 'en'
  client?: HarnessRendererClient | null
}): HarnessStatusViewModel {
  const locale = options.locale ?? 'en'
  const fallbackView = buildHarnessStatusView(options.fallback, locale)
  const [live, setLive] = useState<HarnessStatusViewModel | null>(null)

  useEffect(() => {
    const client = options.client
    if (!client) return undefined

    let active = true
    void client
      .invoke<HarnessStatusRequest, HarnessStatusViewModel>(HARNESS_IPC_CHANNELS.getStatus, { locale })
      .then((view) => {
        if (active) setLive(view)
        return undefined
      })
      .catch(() => undefined)

    const unsubscribe = client.subscribe(HARNESS_IPC_CHANNELS.statusChanged, (view) => {
      if (active) setLive(view)
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [options.client, locale])

  return live ?? fallbackView
}
