/*
 * Verifies toggling, labelling, sorting, and wrap-around next/previous jump
 * navigation for chat message bookmarks.
 */

import { describe, expect, it } from 'vitest'
import {
  findAdjacentBookmark,
  listSessionBookmarks,
  toggleChatBookmark,
  updateBookmarkLabel,
  type ChatBookmark
} from '../src/shared/chat-bookmarks'

describe('chat-bookmarks', () => {
  it('toggles bookmarks on and off and lists them in message-index order', () => {
    let list: ChatBookmark[] = []
    list = toggleChatBookmark(list, { sessionId: 's1', messageId: 'm8', messageIndex: 8, label: 'Root cause' }, 200)
    list = toggleChatBookmark(list, { sessionId: 's1', messageId: 'm2', messageIndex: 2 }, 100)
    list = toggleChatBookmark(list, { sessionId: 's2', messageId: 'm1', messageIndex: 1 }, 150)

    const s1 = listSessionBookmarks(list, 's1')
    expect(s1.map((b) => b.messageId)).toEqual(['m2', 'm8'])
    expect(s1[1].label).toBe('Root cause')

    list = toggleChatBookmark(list, { sessionId: 's1', messageId: 'm2', messageIndex: 2 }, 300)
    expect(listSessionBookmarks(list, 's1').map((b) => b.messageId)).toEqual(['m8'])
  })

  it('updates labels and navigates next and previous with wrap-around', () => {
    const base: ChatBookmark[] = [
      { sessionId: 's1', messageId: 'm2', messageIndex: 2, createdAt: 1 },
      { sessionId: 's1', messageId: 'm6', messageIndex: 6, createdAt: 2 },
      { sessionId: 's1', messageId: 'm12', messageIndex: 12, createdAt: 3 }
    ]

    const labelled = updateBookmarkLabel(base, 's1', 'm6', 'Final fix')
    expect(labelled[1].label).toBe('Final fix')

    expect(findAdjacentBookmark(labelled, 's1', 2, 'next')?.messageId).toBe('m6')
    expect(findAdjacentBookmark(labelled, 's1', 12, 'next')?.messageId).toBe('m2')
    expect(findAdjacentBookmark(labelled, 's1', 6, 'previous')?.messageId).toBe('m2')
    expect(findAdjacentBookmark(labelled, 's1', 2, 'previous')?.messageId).toBe('m12')
  })
})
