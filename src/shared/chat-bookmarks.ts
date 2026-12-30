/*
 * Manages message bookmarks inside long agent chats, supporting toggle,
 * annotation, chronological ordering, and next/previous jump navigation.
 */

export interface ChatBookmark {
  sessionId: string
  messageId: string
  messageIndex: number
  label?: string
  createdAt: number
}

export function toggleChatBookmark(
  bookmarks: readonly ChatBookmark[],
  entry: Omit<ChatBookmark, 'createdAt'>,
  now = Date.now()
): ChatBookmark[] {
  const exists = bookmarks.some((b) => b.sessionId === entry.sessionId && b.messageId === entry.messageId)
  if (exists) {
    return bookmarks.filter((b) => !(b.sessionId === entry.sessionId && b.messageId === entry.messageId))
  }
  const cleanLabel = entry.label?.trim()
  return [
    ...bookmarks,
    {
      ...entry,
      ...(cleanLabel ? { label: cleanLabel } : {}),
      createdAt: now
    }
  ]
}

export function listSessionBookmarks(bookmarks: readonly ChatBookmark[], sessionId: string): ChatBookmark[] {
  return bookmarks
    .filter((b) => b.sessionId === sessionId)
    .toSorted((a, b) => {
      if (a.messageIndex !== b.messageIndex) return a.messageIndex - b.messageIndex
      return a.createdAt - b.createdAt
    })
}

export function updateBookmarkLabel(
  bookmarks: readonly ChatBookmark[],
  sessionId: string,
  messageId: string,
  label: string
): ChatBookmark[] {
  const clean = label.trim()
  const next: ChatBookmark[] = []
  for (const bookmark of bookmarks) {
    if (bookmark.sessionId === sessionId && bookmark.messageId === messageId) {
      next.push(clean ? { ...bookmark, label: clean } : { ...bookmark, label: undefined })
    } else {
      next.push(bookmark)
    }
  }
  return next
}

export function findAdjacentBookmark(
  bookmarks: readonly ChatBookmark[],
  sessionId: string,
  currentIndex: number,
  direction: 'next' | 'previous'
): ChatBookmark | undefined {
  const ordered = listSessionBookmarks(bookmarks, sessionId)
  if (ordered.length === 0) return undefined

  if (direction === 'next') {
    for (const bookmark of ordered) {
      if (bookmark.messageIndex > currentIndex) return bookmark
    }
    return ordered[0]
  }

  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    if (ordered[i].messageIndex < currentIndex) return ordered[i]
  }
  return ordered[ordered.length - 1]
}
