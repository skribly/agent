/*
 * Registers typed Electron IPC handlers and live status broadcasts for a
 * HarnessBootstrap controller, exposing status views, daily digests, and raw
 * snapshots while guaranteeing clean handler removal on dispose.
 */

import { HARNESS_IPC_CHANNELS, type HarnessDigestRequest, type HarnessStatusRequest } from '../../shared/harness-ipc'
import type { HarnessStatusViewModel } from '../../shared/harness-status-view'
import type { HarnessBootstrap } from './harness-bootstrap'

export interface HarnessIpcAdapter {
  handle<TReq, TRes>(channel: string, handler: (request: TReq) => TRes | Promise<TRes>): () => void
  broadcast(channel: string, payload: HarnessStatusViewModel): void
}

export function registerHarnessIpc(
  bootstrap: HarnessBootstrap,
  ipc: HarnessIpcAdapter,
  options?: { locale?: 'pl' | 'en' }
): () => void {
  const defaultLocale = options?.locale ?? 'en'
  const cleanups: Array<() => void> = []

  cleanups.push(
    ipc.handle<HarnessStatusRequest | undefined, HarnessStatusViewModel>(HARNESS_IPC_CHANNELS.getStatus, (req) =>
      bootstrap.getStatusView(req?.locale ?? defaultLocale)
    )
  )

  cleanups.push(
    ipc.handle<HarnessDigestRequest, ReturnType<HarnessBootstrap['getDailyDigest']>>(
      HARNESS_IPC_CHANNELS.getDigest,
      (req) => bootstrap.getDailyDigest(req.date, req.locale ?? defaultLocale)
    )
  )

  cleanups.push(
    ipc.handle<void, ReturnType<HarnessBootstrap['runtime']['getSnapshot']>>(HARNESS_IPC_CHANNELS.getSnapshot, () =>
      bootstrap.runtime.getSnapshot()
    )
  )

  cleanups.push(
    bootstrap.runtime.subscribe((event) => {
      if (event.type !== 'snapshot') return
      ipc.broadcast(HARNESS_IPC_CHANNELS.statusChanged, bootstrap.getStatusView(defaultLocale))
    })
  )

  return () => {
    for (const cleanup of cleanups.splice(0)) {
      cleanup()
    }
  }
}
