/*
 * Pure helpers for watching a pull request from a session: parse a number or
 * URL, fingerprint a snapshot, and stop on merge, close, or a quiet streak.
 * The app polls only while a window is open; there are no webhooks.
 */
export const PR_WATCH_POLL_MS = 30_000
export const PR_WATCH_QUIET_LIMIT = 10

export type PrWatchState = 'OPEN' | 'MERGED' | 'CLOSED'
export type PrWatchStop = 'ended' | 'quiet'

export interface PrWatchSnapshot {
  number: number
  title: string
  state: PrWatchState
  url: string
  updatedAt?: string
}

export interface PrWatch {
  id: string
  projectId: string
  chatId?: string
  number: number
  title: string
  state: PrWatchState
  url: string
  updatedAt?: string
  quiet: number
  stopped?: PrWatchStop
}

export function parsePrRef(raw: string): string | undefined {
  const text = raw.trim()
  if (!text) return undefined
  const fromUrl = /\/pull\/(\d+)\b/i.exec(text)
  if (fromUrl) return fromUrl[1]
  if (/^\d+$/.test(text) && Number(text) > 0) return text
  return undefined
}

export function parsePrState(raw: unknown): PrWatchState | undefined {
  if (typeof raw !== 'string') return undefined
  const state = raw.trim().toUpperCase()
  if (state === 'OPEN' || state === 'MERGED' || state === 'CLOSED') return state
  return undefined
}

export function parsePrSnapshot(raw: unknown): PrWatchSnapshot | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const row = raw as { number?: unknown; title?: unknown; state?: unknown; url?: unknown; updatedAt?: unknown }
  const number =
    typeof row.number === 'number' && Number.isInteger(row.number) && row.number > 0 ? row.number : undefined
  const state = parsePrState(row.state)
  const title = typeof row.title === 'string' ? row.title.trim() : ''
  const url = typeof row.url === 'string' ? row.url.trim() : ''
  if (!number || !state || !title || !/^https?:\/\//i.test(url) || !url.includes(`/pull/${number}`)) return undefined
  const updatedAt = typeof row.updatedAt === 'string' && row.updatedAt.trim() ? row.updatedAt.trim() : undefined
  return { number, title, state, url, ...(updatedAt ? { updatedAt } : {}) }
}

export function prFingerprint(snapshot: Pick<PrWatchSnapshot, 'state' | 'updatedAt'>): string {
  return `${snapshot.state}:${snapshot.updatedAt || ''}`
}

export function nextQuiet(previous: string, snapshot: PrWatchSnapshot, quiet: number): number {
  return prFingerprint(snapshot) === previous ? quiet + 1 : 0
}

export function prWatchStopReason(
  snapshot: PrWatchSnapshot,
  quiet: number,
  limit = PR_WATCH_QUIET_LIMIT
): PrWatchStop | undefined {
  if (snapshot.state === 'MERGED' || snapshot.state === 'CLOSED') return 'ended'
  if (quiet >= limit) return 'quiet'
  return undefined
}

export function appHasOpenWindow(
  windows: Array<{ destroyed?: boolean; visible?: boolean; minimized?: boolean }>
): boolean {
  return windows.some((w) => !w.destroyed && w.visible && !w.minimized)
}

export function prWatchNotice(snapshot: PrWatchSnapshot, stop?: PrWatchStop): string {
  if (stop === 'ended' && snapshot.state === 'MERGED') return `PR #${snapshot.number} został zmergowany.`
  if (stop === 'ended') return `PR #${snapshot.number} został zamknięty.`
  if (stop === 'quiet') return `PR #${snapshot.number} nic się nie zmienił — kończę śledzenie.`
  return `PR #${snapshot.number} (${snapshot.state}): ${snapshot.title}`
}
