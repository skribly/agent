/*
 * Pure helpers for the recent searches of the session history: the last searches, newest first, without repeats that
 * differ only in case or spaces, at most MAX_RECENT_SEARCHES. Stored in the renderer's localStorage as JSON; a stored
 * value that is not a list of strings is read as no searches.
 */
export const MAX_RECENT_SEARCHES = 8
export const MAX_RECENT_SEARCH_LENGTH = 100

const key = (s: string): string => s.replace(/\s+/g, ' ').trim().toLocaleLowerCase()

export function readRecentSearches(raw: string | null): string[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value
      .filter((v): v is string => typeof v === 'string')
      .map((v) => v.replace(/\s+/g, ' ').trim().slice(0, MAX_RECENT_SEARCH_LENGTH))
      .filter(Boolean)
      .slice(0, MAX_RECENT_SEARCHES)
  } catch {
    return []
  }
}

export function rememberSearch(list: readonly string[], query: string): string[] {
  const text = query.replace(/\s+/g, ' ').trim().slice(0, MAX_RECENT_SEARCH_LENGTH)
  if (!text) return [...list]
  return [text, ...list.filter((s) => key(s) !== key(text))].slice(0, MAX_RECENT_SEARCHES)
}
