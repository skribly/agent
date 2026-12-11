/*
 * The "Open in Skribly Agent" link: `skribly://task/<KEY>` (and the older `skryba://` scheme), sent by a Tracker
 * issue page or any tracker link. The link carries an issue key only, never a path, a command or a prompt, so a page
 * cannot make the app run anything. parseDeepLink accepts a key of a letter, up to 19 letters, digits or underscores,
 * a dash and up to 9 digits (DOCS-12, ABC_1-7), uppercases it and refuses everything else, including extra path
 * segments, credentials, a port and over-long links. linkFromArgv finds such a link among the command line arguments
 * Windows and Linux pass to a second start of the app. resolveDeepLink adds the project of a local task with that key.
 */
import type { DeepLinkOpen } from './types'

export const DEEP_LINK_SCHEMES = ['skribly', 'skryba'] as const
export const DEEP_LINK_MAX = 200
const KEY = /^[A-Za-z][A-Za-z0-9_]{0,19}-\d{1,9}$/

export interface DeepLinkTask {
  kind: 'task'
  key: string
}

export function parseDeepLink(raw: string): DeepLinkTask | undefined {
  if (typeof raw !== 'string' || raw.length > DEEP_LINK_MAX) return undefined
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return undefined
  }
  const scheme = url.protocol.slice(0, -1).toLowerCase()
  if (!(DEEP_LINK_SCHEMES as readonly string[]).includes(scheme)) return undefined
  if (url.username || url.password || url.port || url.search || url.hash) return undefined
  if (url.hostname.toLowerCase() !== 'task') return undefined
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts.length !== 1) return undefined
  let key: string
  try {
    key = decodeURIComponent(parts[0])
  } catch {
    return undefined
  }
  return KEY.test(key) ? { kind: 'task', key: key.toUpperCase() } : undefined
}

export function linkFromArgv(argv: readonly string[]): string | undefined {
  return argv.find((arg) => DEEP_LINK_SCHEMES.some((scheme) => arg.toLowerCase().startsWith(`${scheme}://`)))
}

export function resolveDeepLink(
  raw: string,
  tasks: ReadonlyArray<{ key: string; projectId: string }>
): DeepLinkOpen | undefined {
  const link = parseDeepLink(raw)
  if (!link) return undefined
  const match = tasks.find((t) => t.key.toUpperCase() === link.key)
  return match ? { key: link.key, projectId: match.projectId } : { key: link.key }
}
