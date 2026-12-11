/*
 * Receives "Open in Skribly Agent" links (shared/deep-link.ts) from the operating system: `open-url` on macOS
 * (registered synchronously in startApp() before will-finish-launching and app.whenReady() so cold-start links
 * are captured), the arguments of a second start on Windows and Linux, and the arguments of the first start.
 * A valid link verifies the tracker host against configured tracker accounts, looks the key up among local tasks,
 * and emits `deeplink:task` to the renderer. An invalid or unknown-host link emits a rejected notice so the user
 * sees that the link was refused; nothing is ever executed or fetched.
 */
import { extractConfiguredTrackerHosts, resolveDeepLink } from '@shared/deep-link'
import type { DeepLinkOpen } from '@shared/types'
import { emit } from '../bus'
import { localTasks } from './tasks'
import { listAccounts } from './trackers'

let pending: DeepLinkOpen | null = null

export function receiveDeepLink(raw: string | undefined): boolean {
  if (!raw) return false
  let tasks: ReadonlyArray<{ key: string; projectId: string }> = []
  try {
    tasks = localTasks()
  } catch {}
  let hosts = new Set<string>()
  try {
    hosts = extractConfiguredTrackerHosts(listAccounts())
  } catch {}
  const open = resolveDeepLink(raw, tasks, hosts)
  if (!open) {
    const notice: DeepLinkOpen = {
      key: '',
      rejected: true,
      reason: 'invalid_or_unknown_host'
    }
    pending = notice
    emit('deeplink:task', notice)
    return false
  }
  pending = open
  emit('deeplink:task', open)
  return true
}

export function deepLinkTake(): DeepLinkOpen | null {
  const out = pending
  pending = null
  return out
}
