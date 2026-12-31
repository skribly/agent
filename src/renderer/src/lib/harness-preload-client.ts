/*
 * Adapts the Electron preload `window.skribly` bridge into a typed
 * HarnessRendererClient for useHarnessStatus, returning null safely outside
 * Electron (SSR, browser preview, or demo mode).
 */

import type { HarnessStatusViewModel } from '@shared/harness-status-view'
import type { HarnessRendererClient } from './use-harness-status'

export interface SkriblyPreloadBridge {
  invoke(method: string, ...args: unknown[]): Promise<unknown>
  on(listener: (name: string, payload: unknown) => void): () => void
}

function readDefaultBridge(): SkriblyPreloadBridge | null {
  const candidate = (globalThis as { skribly?: SkriblyPreloadBridge }).skribly
  if (!candidate || typeof candidate.invoke !== 'function' || typeof candidate.on !== 'function') {
    return null
  }
  return candidate
}

export function createPreloadHarnessClient(bridge?: SkriblyPreloadBridge | null): HarnessRendererClient | null {
  const resolved = bridge === undefined ? readDefaultBridge() : bridge
  if (!resolved) return null

  return {
    invoke<TReq, TRes>(channel: string, request?: TReq): Promise<TRes> {
      return resolved.invoke(channel, request) as Promise<TRes>
    },

    subscribe(channel: string, listener: (payload: HarnessStatusViewModel) => void): () => void {
      return resolved.on((name, payload) => {
        if (name !== channel || !payload || typeof payload !== 'object') return
        listener(payload as HarnessStatusViewModel)
      })
    }
  }
}
