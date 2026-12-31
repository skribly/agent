/*
 * Tests attachHarnessToAppLifecycle binding to Electron `before-quit` and
 * guarantees idempotent single disposal even when called both manually and on quit.
 */

import { describe, expect, it, vi } from 'vitest'
import type { ElectronIpcMainLike } from '../src/main/services/harness-electron-ipc'
import { attachHarnessToAppLifecycle, type ElectronAppLifecycleLike } from '../src/main/services/harness-lifecycle'

describe('attachHarnessToAppLifecycle', () => {
  it('registers before-quit cleanup and disposes IPC handlers exactly once', () => {
    const quitListeners: Array<() => void> = []
    const app: ElectronAppLifecycleLike = {
      once(_event, listener) {
        quitListeners.push(listener)
      }
    }

    const removeHandler = vi.fn<(channel: string) => void>()
    const ipcMain: ElectronIpcMainLike = {
      handle() {},
      removeHandler
    }

    const attached = attachHarnessToAppLifecycle(app, {
      ipcMain,
      getWindows: () => [],
      locale: 'pl'
    })

    expect(quitListeners).toHaveLength(1)
    quitListeners[0]?.()
    const removalsAfterQuit = removeHandler.mock.calls.length
    expect(removalsAfterQuit).toBeGreaterThan(0)

    attached.dispose()
    expect(removeHandler.mock.calls.length).toBe(removalsAfterQuit)
  })
})
