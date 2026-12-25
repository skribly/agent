/*
 * Keeps the sessions in the order they were used, for Ctrl+Tab between recently used sessions.
 *
 * The most recently used session is first. A session that gets the focus moves to the front, and sessions that no
 * longer exist are dropped. While Ctrl+Tab steps through the list, the order stays as it was when the stepping began,
 * so repeated presses walk back through the history instead of bouncing between two sessions.
 */

export const RECENT_SESSIONS_MAX = 30

export function touchRecent(list: string[], id: string): string[] {
  if (list[0] === id) return list
  return [id, ...list.filter((x) => x !== id)].slice(0, RECENT_SESSIONS_MAX)
}

export function pruneRecent(list: string[], alive: (id: string) => boolean): string[] {
  const kept = list.filter(alive)
  return kept.length === list.length ? list : kept
}

export function stepRecent(list: string[], at: number, delta: 1 | -1): number {
  const n = list.length
  if (n < 2) return -1
  if (at < 0) return delta === 1 ? 1 : n - 1
  return (at + delta + n) % n
}
