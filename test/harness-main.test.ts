/*
 * Tests startHarnessMain single-call main-process initialization covering live
 * window status broadcasts, IPC handler queries, handoff queue routing, and
 * unified disposal.
 */

import { describe, expect, it, vi } from 'vitest'
import type { ElectronIpcMainLike, ElectronWindowLike } from '../src/main/services/harness-electron-ipc'
import { startHarnessMain } from '../src/main/services/harness-main'
import { HARNESS_IPC_CHANNELS } from '../src/shared/harness-ipc'

describe('startHarnessMain', () => {
  it('wires bootstrap, Electron IPC handlers, and live broadcasts and tears down cleanly on dispose', async () => {
    const handlers = new Map<string, (event: unknown, arg: unknown) => unknown>()
    const ipcMain: ElectronIpcMainLike = {
      handle(channel, listener) {
        handlers.set(channel, listener)
      },
      removeHandler(channel) {
        handlers.delete(channel)
      }
    }

    const send = vi.fn<(channel: string, payload: unknown) => void>()
    const windows: ElectronWindowLike[] = [
      { isDestroyed: () => false, webContents: { isDestroyed: () => false, send } }
    ]

    const started = startHarnessMain({
      ipcMain,
      getWindows: () => windows,
      locale: 'pl',
      runtime: { dailyBudgetUsd: 15 }
    })

    started.bootstrap.runtime.registerSession({
      id: 'sess-main-1',
      agent: 'claude',
      model: 'claude-sonnet-4-6',
      folder: '/repo',
      issueKey: 'SKR-100'
    })

    expect(send).toHaveBeenCalledTimes(1)
    expect(handlers.has(HARNESS_IPC_CHANNELS.getStatus)).toBe(true)
    expect(handlers.has(HARNESS_IPC_CHANNELS.enqueueHandoff)).toBe(true)

    const digest = (await handlers.get(HARNESS_IPC_CHANNELS.getDigest)?.({}, { date: '2026-12-31' })) as {
      linkedIssues: string[]
    }
    expect(digest.linkedIssues).toEqual(['SKR-100'])

    started.dispose()
    expect(handlers.size).toBe(0)
  })
})
