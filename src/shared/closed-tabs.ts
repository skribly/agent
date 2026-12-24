/*
 * Pure helper for reopening a closed editor tab of the Code view: the list of closed tabs, newest last, at most
 * MAX_CLOSED_TABS. Closing a tab that is already in the list moves it to the end, so it is reopened once.
 */
export const MAX_CLOSED_TABS = 20

export function pushClosed<T extends { id: string }>(closed: readonly T[], tab: T): T[] {
  return [...closed.filter((t) => t.id !== tab.id), tab].slice(-MAX_CLOSED_TABS)
}
