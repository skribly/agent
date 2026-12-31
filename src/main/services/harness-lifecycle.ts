/*
 * Binds startHarnessMain to Electron's application `before-quit` lifecycle
 * event with idempotent disposal protection so IPC handlers and runtime
 * subscriptions are always cleaned up exactly once on exit.
 */

import { startHarnessMain, type StartedHarnessMain, type StartHarnessMainOptions } from './harness-main'

export interface ElectronAppLifecycleLike {
  once(event: 'before-quit', listener: () => void): void
}

export function attachHarnessToAppLifecycle(
  app: ElectronAppLifecycleLike,
  options: StartHarnessMainOptions
): StartedHarnessMain {
  const started = startHarnessMain(options)
  let disposed = false

  const safeDispose = () => {
    if (disposed) return
    disposed = true
    started.dispose()
  }

  app.once('before-quit', safeDispose)

  return {
    bootstrap: started.bootstrap,
    dispose: safeDispose
  }
}
