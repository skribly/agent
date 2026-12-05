/*
 * This hook tells the renderer whether the window is narrower than the kit's 48rem breakpoint.
 * It is used by the card collections that become the kit's swipe row on a phone-sized window.
 *
 * The query is the same one the kit's SwipeRow watches, so the grid and the swipe row never disagree about the width.
 */
import { useSyncExternalStore } from 'react'

const WIDE = '(min-width: 48rem)'

const watchWide = (change: () => void): (() => void) => {
  const list = window.matchMedia(WIDE)
  list.addEventListener('change', change)
  return () => list.removeEventListener('change', change)
}

export function useNarrow(): boolean {
  return !useSyncExternalStore(watchWide, () => window.matchMedia(WIDE).matches)
}
