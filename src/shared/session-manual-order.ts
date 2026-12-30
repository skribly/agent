/*
 * Persists and applies manual drag-and-drop ordering for session rows while
 * keeping newly created sessions at the top in their natural order.
 */

export interface OrderableSession {
  id: string
}

export function reorderSessionIds(order: readonly string[], sourceId: string, targetId: string): string[] {
  if (sourceId === targetId) return [...order]
  const from = order.indexOf(sourceId)
  const to = order.indexOf(targetId)
  if (from < 0 || to < 0) return [...order]

  const next = [...order]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

export function applyManualSessionOrder<T extends OrderableSession>(
  sessions: readonly T[],
  savedOrder: readonly string[]
): T[] {
  if (savedOrder.length === 0) return [...sessions]

  const rank = new Map<string, number>()
  for (let i = 0; i < savedOrder.length; i += 1) {
    if (!rank.has(savedOrder[i])) rank.set(savedOrder[i], i)
  }

  const unseen: T[] = []
  const ordered: { session: T; pos: number }[] = []

  for (const session of sessions) {
    const pos = rank.get(session.id)
    if (pos === undefined) unseen.push(session)
    else ordered.push({ session, pos })
  }

  const sorted = ordered.toSorted((a, b) => a.pos - b.pos)
  const out: T[] = [...unseen]
  for (const item of sorted) {
    out.push(item.session)
  }
  return out
}

export function pruneManualSessionOrder(savedOrder: readonly string[], liveIds: readonly string[]): string[] {
  const live = new Set(liveIds)
  const seen = new Set<string>()
  const out: string[] = []
  for (const id of savedOrder) {
    if (!live.has(id) || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}
