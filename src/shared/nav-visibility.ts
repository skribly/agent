/*
 * Manages hidden sidebar navigation entries (always preserving core entries)
 * and wide-screen chat column width presets for user layout preferences.
 */

export interface NavEntry {
  id: string
  label: string
  pinned?: boolean
}

export type ChatWidthPreset = 'standard' | 'wide' | 'full'

export const CHAT_WIDTH_PX: Readonly<Record<ChatWidthPreset, number | '100%'>> = {
  standard: 760,
  wide: 1040,
  full: '100%'
}

export function toggleHiddenNavEntry(
  hiddenIds: readonly string[],
  entryId: string,
  pinnedIds: readonly string[] = []
): string[] {
  if (pinnedIds.includes(entryId)) return [...hiddenIds]
  if (hiddenIds.includes(entryId)) {
    return hiddenIds.filter((id) => id !== entryId)
  }
  return [...hiddenIds, entryId]
}

export function filterVisibleNavEntries<T extends NavEntry>(entries: readonly T[], hiddenIds: readonly string[]): T[] {
  const hidden = new Set(hiddenIds)
  return entries.filter((entry) => entry.pinned || !hidden.has(entry.id))
}

export function resolveChatColumnWidth(preset: ChatWidthPreset): number | '100%' {
  return CHAT_WIDTH_PX[preset] ?? CHAT_WIDTH_PX.standard
}
