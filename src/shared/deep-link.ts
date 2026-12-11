/*
 * The "Open in Skribly Agent" link: `skribly://open?tracker=<host>&issue=<KEY>` (with optional `&session=<id>`),
 * plus the legacy `skribly://task/<KEY>` and `skryba://` forms. The link carries a tracker host, issue key, and
 * optional session identifier only — never a path, command, or prompt — so a web page cannot make the app run
 * anything. parseDeepLink validates the scheme, host, issue key, and session id, refusing credentials, ports,
 * fragments, unknown parameters, path traversal, javascript: values, and over-long links. resolveDeepLink checks
 * the tracker host against the user's configured tracker accounts and matches a local task key to its project.
 */
import type { DeepLinkOpen } from './types'

export const DEEP_LINK_SCHEMES = ['skribly', 'skryba'] as const
export const DEEP_LINK_MAX = 200
const KEY = /^[A-Za-z][A-Za-z0-9_]{0,19}-\d{1,9}$/
const HOST = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?(?::\d{1,5})?$/i
const SESSION = /^[A-Za-z0-9_-]{1,64}$/
const OPEN_PARAMS = new Set(['tracker', 'issue', 'session'])

export interface DeepLinkTask {
  kind: 'open' | 'task'
  key: string
  trackerHost?: string
  sessionId?: string
}

export function parseDeepLink(raw: string): DeepLinkTask | undefined {
  if (typeof raw !== 'string' || raw.length > DEEP_LINK_MAX) return undefined
  if (/javascript:/i.test(raw)) return undefined
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return undefined
  }
  const scheme = url.protocol.slice(0, -1).toLowerCase()
  if (!(DEEP_LINK_SCHEMES as readonly string[]).includes(scheme)) return undefined
  if (url.username || url.password || url.port || url.hash) return undefined

  const host = url.hostname.toLowerCase()
  if (host === 'open') {
    if (url.pathname && url.pathname !== '/') return undefined
    for (const paramKey of url.searchParams.keys()) {
      if (!OPEN_PARAMS.has(paramKey)) return undefined
    }
    const tracker = url.searchParams.get('tracker')?.trim().toLowerCase()
    const issue = url.searchParams.get('issue')?.trim()
    const session = url.searchParams.get('session')?.trim()
    if (!tracker || !HOST.test(tracker) || tracker.includes('..')) return undefined
    if (!issue || !KEY.test(issue)) return undefined
    if (session !== undefined && session.length > 0 && !SESSION.test(session)) return undefined
    return {
      kind: 'open',
      key: issue.toUpperCase(),
      trackerHost: tracker,
      ...(session ? { sessionId: session } : {})
    }
  }

  if (host === 'task') {
    if (url.search) return undefined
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

  return undefined
}

export function linkFromArgv(argv: readonly string[]): string | undefined {
  return argv.find((arg) => DEEP_LINK_SCHEMES.some((scheme) => arg.toLowerCase().startsWith(`${scheme}://`)))
}

export function extractConfiguredTrackerHosts(accounts: ReadonlyArray<{ url: string }>): Set<string> {
  const hosts = new Set<string>()
  for (const account of accounts) {
    try {
      const parsed = new URL(account.url)
      hosts.add(parsed.host.toLowerCase())
      hosts.add(parsed.hostname.toLowerCase())
    } catch {}
  }
  return hosts
}

export function resolveDeepLink(
  raw: string,
  tasks: ReadonlyArray<{ key: string; projectId: string }>,
  configuredHosts?: ReadonlySet<string>
): DeepLinkOpen | undefined {
  const link = parseDeepLink(raw)
  if (!link) return undefined
  if (link.trackerHost) {
    if (!configuredHosts || !configuredHosts.has(link.trackerHost.toLowerCase())) {
      return undefined
    }
  }
  const match = tasks.find((t) => t.key.toUpperCase() === link.key)
  return {
    key: link.key,
    ...(match ? { projectId: match.projectId } : {}),
    ...(link.trackerHost ? { trackerHost: link.trackerHost } : {}),
    ...(link.sessionId ? { sessionId: link.sessionId } : {})
  }
}
