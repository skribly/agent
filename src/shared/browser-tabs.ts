/*
 * Pure helpers for the tabs of the browser view: a copy of a tab placed right after it, with a new id.
 */
export interface BrowserTabLike {
  id: string
  kind: string
  url: string
  title: string
}

export function duplicateTab<T extends BrowserTabLike>(
  tabs: readonly T[],
  id: string,
  newId: string
): { tabs: T[]; copy?: T } {
  const at = tabs.findIndex((t) => t.id === id)
  if (at < 0 || tabs.some((t) => t.id === newId)) return { tabs: [...tabs] }
  const copy = { ...tabs[at], id: newId }
  const next = [...tabs]
  next.splice(at + 1, 0, copy)
  return { tabs: next, copy }
}
