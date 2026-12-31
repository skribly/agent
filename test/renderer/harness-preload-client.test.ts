/*
 * Tests createPreloadHarnessClient invocation forwarding, channel-filtered
 * event subscriptions, and safe null fallback outside Electron.
 */

import { describe, expect, it, vi } from 'vitest'
import {
  createPreloadHarnessClient,
  type SkriblyPreloadBridge
} from '../../src/renderer/src/lib/harness-preload-client'
import { HARNESS_IPC_CHANNELS } from '../../src/shared/harness-ipc'
import type { HarnessStatusViewModel } from '../../src/shared/harness-status-view'

describe('createPreloadHarnessClient', () => {
  it('returns null safely when no preload bridge is available', () => {
    expect(createPreloadHarnessClient(null)).toBeNull()
  })

  it('forwards invoke calls and filters event broadcasts by channel name', async () => {
    const listeners: Array<(name: string, payload: unknown) => void> = []
    const invoke = vi.fn<(method: string, ...args: unknown[]) => Promise<unknown>>().mockResolvedValue({
      tone: 'accent',
      pills: []
    })
    const unsubscribeSpy = vi.fn<() => void>()
    const bridge: SkriblyPreloadBridge = {
      invoke,
      on(listener) {
        listeners.push(listener)
        return unsubscribeSpy
      }
    }

    const client = createPreloadHarnessClient(bridge)
    expect(client).not.toBeNull()

    await client?.invoke(HARNESS_IPC_CHANNELS.getStatus, { locale: 'pl' })
    expect(invoke).toHaveBeenCalledWith(HARNESS_IPC_CHANNELS.getStatus, { locale: 'pl' })

    const received: HarnessStatusViewModel[] = []
    const unsub = client?.subscribe(HARNESS_IPC_CHANNELS.statusChanged, (view) => {
      received.push(view)
    })

    for (const emit of listeners) {
      emit('other:event', { tone: 'danger', pills: [] })
      emit(HARNESS_IPC_CHANNELS.statusChanged, { tone: 'warning', pills: [] })
    }
    expect(received).toHaveLength(1)
    expect(received[0]?.tone).toBe('warning')

    unsub?.()
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1)
  })
})
