/*
 * Receives "Open in Skribly Agent" links (shared/deep-link.ts) from the operating system: `open-url` on macOS, the
 * arguments of a second start on Windows and Linux, and the arguments of the first start. A valid link looks the key
 * up among the local tasks of every project and tells the renderer (`deeplink:task`), which opens the Tasks view of
 * that project or says that the task is not there yet; nothing is started or fetched. A link that arrives before the
 * window is ready waits in `pending` until the renderer takes it (`deepLinkTake`). An invalid link is dropped.
 */
import { resolveDeepLink } from '@shared/deep-link'
import type { DeepLinkOpen } from '@shared/types'
import { emit } from '../bus'
import { localTasks } from './tasks'

let pending: DeepLinkOpen | null = null

export function receiveDeepLink(raw: string | undefined): boolean {
  if (!raw) return false
  let tasks: ReadonlyArray<{ key: string; projectId: string }> = []
  try {
    tasks = localTasks()
  } catch {}
  const open = resolveDeepLink(raw, tasks)
  if (!open) return false
  pending = open
  emit('deeplink:task', open)
  return true
}

export function deepLinkTake(): DeepLinkOpen | null {
  const out = pending
  pending = null
  return out
}
