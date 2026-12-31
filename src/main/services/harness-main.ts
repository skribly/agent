/*
 * Single-call main-process entry point composing createHarnessBootstrap,
 * createElectronHarnessIpcAdapter, and registerHarnessIpc with unified cleanup
 * on application shutdown.
 */

import { createHarnessBootstrap, type HarnessBootstrap, type HarnessBootstrapOptions } from './harness-bootstrap'
import {
  createElectronHarnessIpcAdapter,
  type ElectronIpcMainLike,
  type ElectronWindowLike
} from './harness-electron-ipc'
import { registerHarnessIpc } from './harness-ipc'

export interface StartHarnessMainOptions extends HarnessBootstrapOptions {
  ipcMain: ElectronIpcMainLike
  getWindows: () => readonly ElectronWindowLike[]
}

export interface StartedHarnessMain {
  bootstrap: HarnessBootstrap
  dispose(): void
}

export function startHarnessMain(options: StartHarnessMainOptions): StartedHarnessMain {
  const { ipcMain, getWindows, ...bootstrapOptions } = options
  const bootstrap = createHarnessBootstrap(bootstrapOptions)
  const ipcAdapter = createElectronHarnessIpcAdapter({ ipcMain, getWindows })
  const disposeIpc = registerHarnessIpc(bootstrap, ipcAdapter, { locale: bootstrapOptions.locale })

  return {
    bootstrap,
    dispose() {
      disposeIpc()
      bootstrap.dispose()
    }
  }
}
