/*
 * Tests createElectronHarnessIpcAdapter end-to-end with createHarnessBootstrap
 * and registerHarnessIpc, verifying ipcMain registration/removal and safe
 * broadcasting to live windows while skipping destroyed windows.
 */

import { describe, expect, it, vi } from 'vitest'
import { createHarnessBootstrap } from '../src/main/services/harness-bootstrap'
import {
  createElectronHarnessIpcAdapter,
  type ElectronIpcMainLike,
  type ElectronWindowLike
} from '../src/main/services/harness-electron-ipc'
import { registerHarnessIpc } from '../src/main/services/harness-ipc'
import { HARNESS_IPC_CHANNELS } from '../src/shared/harness-ipc'

describe('createElectronHarnessIpcAdapter', () => {
  it('routes ipcMain handlers, skips destroyed windows on broadcast, and removes handlers on dispose', async () => {
    const registered = new Map<string, (event: unknown, arg: unknown) => unknown>()
    const ipcMain: ElectronIpcMainLike = {
      handle(channel, listener) {
        registered.set(channel, listener)
      },
      removeHandler(channel) {
        registered.delete(channel)
      }
    }

    const liveSend = vi.fn<(channel: string, payload: unknown) => void>()
    const deadSend = vi.fn<(channel: string, payload: unknown) => void>()
    const windows: ElectronWindowLike[] = [
      { isDestroyed: () => false, webContents: { isDestroyed: () => false, send: liveSend } },
      { isDestroyed: () => true, webContents: { isDestroyed: () => false, send: deadSend } }
    ]

    const adapter = createElectronHarnessIpcAdapter({ ipcMain, getWindows: () => windows })
    const bootstrap = createHarnessBootstrap({ locale: 'pl' })
    const dispose = registerHarnessIpc(bootstrap, adapter, { locale: 'pl' })

    bootstrap.runtime.registerSession({
      id: 'sess-e1',
      agent: 'claude',
      model: 'claude-sonnet-4-6',
      folder: '/repo'
    })

    expect(liveSend).toHaveBeenCalledTimes(1)
    expect(liveSend.mock.calls[0]?.[0]).toBe(HARNESS_IPC_CHANNELS.statusChanged)
    expect(deadSend).not.toHaveBeenCalled()

    const status = (await registered.get(HARNESS_IPC_CHANNELS.getStatus)?.({}, { locale: 'en' })) as {
      pills: Array<{ label: string }>
    }
    expect(status.pills.some((p) => p.label === 'Running: 1')).toBe(true)

    dispose()
    expect(registered.size).toBe(0)
    bootstrap.dispose()
  })
})
