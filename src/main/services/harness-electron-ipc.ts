/*
 * Adapts Electron's ipcMain and BrowserWindow collection to HarnessIpcAdapter
 * so registerHarnessIpc can bind real main-process channels and broadcast live
 * status updates safely across all non-destroyed windows.
 */

import type { HarnessStatusViewModel } from '../../shared/harness-status-view'
import type { HarnessIpcAdapter } from './harness-ipc'

export interface ElectronIpcMainLike {
  handle(channel: string, listener: (event: unknown, arg: unknown) => unknown): void
  removeHandler(channel: string): void
}

export interface ElectronWindowLike {
  isDestroyed(): boolean
  webContents: {
    isDestroyed(): boolean
    send(channel: string, payload: unknown): void
  }
}

export function createElectronHarnessIpcAdapter(options: {
  ipcMain: ElectronIpcMainLike
  getWindows: () => readonly ElectronWindowLike[]
}): HarnessIpcAdapter {
  const { ipcMain, getWindows } = options

  return {
    handle<TReq, TRes>(channel: string, handler: (request: TReq) => TRes | Promise<TRes>): () => void {
      ipcMain.handle(channel, (_event, arg) => handler(arg as TReq))
      return () => {
        ipcMain.removeHandler(channel)
      }
    },

    broadcast(channel: string, payload: HarnessStatusViewModel): void {
      for (const win of getWindows()) {
        if (win.isDestroyed() || win.webContents.isDestroyed()) continue
        win.webContents.send(channel, payload)
      }
    }
  }
}
