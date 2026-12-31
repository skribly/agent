/*
 * Tests bookmarks on agent answers: the list names each bookmarked answer by its first line and its place, only an
 * answer with text can be bookmarked, the mark comes back after a save and a restart, and a rewind or a fork keeps the
 * marks of the messages it keeps.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chatBookmarks, toggleBookmark } from '../src/shared/chat-bookmarks'
import type { Chat, useChats as Store } from '../src/renderer/src/store/chats'

const talk = [
  { role: 'user' as const, text: 'First' },
  { role: 'agent' as const, text: '## Plan\n\nDo it' },
  { role: 'user' as const, text: 'Second' },
  { role: 'tool' as const, text: 'Read a.ts' },
  { role: 'agent' as const, text: 'Done' }
]

describe('bookmarks of a chat', () => {
  it('lists the bookmarked answers in the order of the conversation', () => {
    const marked = toggleBookmark(toggleBookmark(talk, 4), 1)
    expect(chatBookmarks(marked)).toEqual([
      { index: 1, label: 'Plan' },
      { index: 4, label: 'Done' }
    ])
    expect(chatBookmarks(toggleBookmark(marked, 1))).toEqual([{ index: 4, label: 'Done' }])
  })

  it('leaves the list as it is for anything but an answer with text', () => {
    const list = [...talk, { role: 'agent' as const, text: ' ' }]
    for (const index of [0, 3, 5, 9, -1]) expect(toggleBookmark(list, index)).toBe(list)
  })
})

describe('bookmarks in the chat store', () => {
  let useChats: typeof Store
  let saved: (chats: Chat[]) => Chat[]
  const marks = (id = 'c') => chatBookmarks(useChats.getState().chats.find((c) => c.id === id)?.messages ?? [])

  beforeEach(async () => {
    vi.resetModules()
    vi.useFakeTimers()
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
    vi.stubGlobal('window', {
      skribly: { platform: 'darwin', on: () => () => undefined, invoke: async () => undefined }
    })
    const store = await import('../src/renderer/src/store/chats')
    useChats = store.useChats
    saved = (chats) => store.restoreChats(JSON.parse(JSON.stringify(store.chatsToSave(chats))))
    const chat = { id: 'c', agent: 'claude', cwd: '/work', title: 'Chat', messages: talk, busy: false } as Chat
    useChats.setState({ chats: [chat] })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('keeps a bookmark through a save and a restart', () => {
    useChats.getState().toggleBookmark('c', 1)
    expect(chatBookmarks(saved(useChats.getState().chats)[0].messages)).toEqual([{ index: 1, label: 'Plan' }])
  })

  it('keeps the bookmarks of the messages that a rewind or a fork keeps', async () => {
    useChats.getState().toggleBookmark('c', 1)
    useChats.getState().toggleBookmark('c', 4)
    const fork = useChats.getState().fork('c', 1)
    expect(marks(fork)).toEqual([{ index: 1, label: 'Plan' }])
    await useChats.getState().rewind('c', 2)
    expect(marks()).toEqual([{ index: 1, label: 'Plan' }])
  })
})
