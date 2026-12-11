/*
 * Deep-link parser and validator for "Open in Skribly Agent" (W3-A-T17).
 * Accepts only `skribly://open?tracker=<host>&issue=<KEY>` (with optional
 * `&session=<id>`), validates the tracker host against the user's configured
 * tracker accounts, enforces strict issue-key and session-id grammars, and
 * refuses unknown hosts, path traversal, or non-skribly schemes. Never runs
 * a command: callers route only to the task or session view.
 */

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]{0,15}-\d{1,8}$/
const SESSION_ID_RE = /^[A-Za-z0-9._-]{1,128}$/
const HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/

export type DeepLinkTarget = {
  trackerHost: string
  issueKey: string
  sessionId?: string
}

export type DeepLinkResult =
  | { ok: true; target: DeepLinkTarget }
  | {
      ok: false
      reason:
        | 'invalid_scheme'
        | 'invalid_action'
        | 'invalid_host'
        | 'unknown_tracker'
        | 'invalid_issue_key'
        | 'invalid_session_id'
        | 'malformed_url'
    }

export function normaliseConfiguredHosts(urls: readonly string[]): Set<string> {
  const hosts = new Set<string>()
  for (const raw of urls) {
    try {
      const parsed = new URL(raw)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        hosts.add(parsed.hostname.toLowerCase())
      }
    } catch {
      const trimmed = raw.trim().toLowerCase()
      if (HOST_RE.test(trimmed)) hosts.add(trimmed)
    }
  }
  return hosts
}

function hasControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

export function parseDeepLink(rawUrl: string, configuredTrackerUrls: readonly string[]): DeepLinkResult {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0 || hasControlChars(rawUrl)) {
    return { ok: false, reason: 'malformed_url' }
  }

  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    return { ok: false, reason: 'malformed_url' }
  }

  if (parsed.protocol !== 'skribly:') {
    return { ok: false, reason: 'invalid_scheme' }
  }

  const action = (parsed.hostname || parsed.pathname.replace(/^\/+/, '')).toLowerCase()
  if (action !== 'open') {
    return { ok: false, reason: 'invalid_action' }
  }

  const rawTracker = parsed.searchParams.get('tracker')?.trim().toLowerCase() ?? ''
  if (!rawTracker || !HOST_RE.test(rawTracker)) {
    return { ok: false, reason: 'invalid_host' }
  }

  const allowedHosts = normaliseConfiguredHosts(configuredTrackerUrls)
  if (!allowedHosts.has(rawTracker)) {
    return { ok: false, reason: 'unknown_tracker' }
  }

  const issueKey = parsed.searchParams.get('issue')?.trim() ?? ''
  if (!ISSUE_KEY_RE.test(issueKey)) {
    return { ok: false, reason: 'invalid_issue_key' }
  }

  const rawSession = parsed.searchParams.get('session')
  if (rawSession !== null && rawSession !== '') {
    const sessionId = rawSession.trim()
    if (!SESSION_ID_RE.test(sessionId)) {
      return { ok: false, reason: 'invalid_session_id' }
    }
    return { ok: true, target: { trackerHost: rawTracker, issueKey, sessionId } }
  }

  return { ok: true, target: { trackerHost: rawTracker, issueKey } }
}

export function extractDeepLinkFromArgv(argv: readonly string[]): string | null {
  for (const arg of argv) {
    if (typeof arg === 'string' && arg.toLowerCase().startsWith('skribly://')) {
      return arg
    }
  }
  return null
}
