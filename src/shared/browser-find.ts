/*
 * Finding text on the page of a browser tab: which key press asks for the find bar, in the app and in the page of a tab
 * alike, and how the reports of Chromium's own search become the "2 of 5" of the bar.
 *
 * Chromium counts in the background and can report several times per search: a report of an earlier search is dropped,
 * and an unfinished one never moves the bar back to "no match".
 */
export interface FindKey {
  key: string
  code: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

export function isFindKey(event: FindKey, mac: boolean): boolean {
  if (event.altKey || event.shiftKey) return false
  if (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) return false
  const key = event.key.toLowerCase()
  return key === 'f' || (event.code === 'KeyF' && !/^[a-z]$/.test(key))
}

export interface FindReport {
  requestId: number
  matches: number
  activeMatchOrdinal: number
  finalUpdate: boolean
}

export interface FindCount {
  matches: number
  at: number
  done: boolean
}

export const NO_SEARCH = -1
export const NO_COUNT: FindCount = { matches: 0, at: 0, done: false }

export function countFrom(before: FindCount, report: FindReport): FindCount {
  const matches = Math.max(report.matches, 0)
  if (!report.finalUpdate && !matches) return before
  const at = report.activeMatchOrdinal > 0 ? report.activeMatchOrdinal : before.at
  return { matches, at: Math.min(at, matches), done: report.finalUpdate }
}
