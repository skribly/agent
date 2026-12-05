/*
 * Tests of the chat composer stash: parsing a stored list, dropping empty or broken
 * entries, capping it at one hundred, replacing an item by id, and picking the latest
 * draft of the same chat.
 */
import { describe, expect, it } from 'vitest'
import {
  CHAT_STASH_MAX,
  addChatStash,
  latestChatStash,
  parseChatStashes,
  removeChatStash,
  type ChatStash
} from '../src/shared/chat-stash'

const row = (id: string, extra: Partial<ChatStash> = {}): ChatStash => ({
  id,
  text: `draft ${id}`,
  files: [],
  savedAt: '2026-11-28T10:00:00.000Z',
  ...extra
})

describe('chat stash', () => {
  it('drops empty and broken entries', () => {
    expect(parseChatStashes({ not: 'a list' })).toEqual([])
    expect(parseChatStashes([null, { id: 'x', text: '  ', files: [] }, { id: 'ok', text: 'hi', files: [] }])).toEqual([
      { id: 'ok', text: 'hi', files: [], savedAt: '1970-01-01T00:00:00.000Z' }
    ])
  })

  it('caps the list and keeps the newest first', () => {
    const many = Array.from({ length: CHAT_STASH_MAX + 5 }, (_, i) => row(`old-${i}`))
    const next = addChatStash(many, row('fresh', { text: 'new' }))
    expect(next).toHaveLength(CHAT_STASH_MAX)
    expect(next[0].id).toBe('fresh')
    expect(next[0].text).toBe('new')
  })

  it('replaces an entry with the same id and removes one by id', () => {
    const list = addChatStash([row('a'), row('b')], row('a', { text: 'updated' }))
    expect(list.map((s) => `${s.id}:${s.text}`)).toEqual(['a:updated', 'b:draft b'])
    expect(removeChatStash(list, 'a').map((s) => s.id)).toEqual(['b'])
  })

  it('prefers the latest stash of the same chat', () => {
    const list = [row('other', { chatId: 'c2' }), row('mine', { chatId: 'c1' }), row('older', { chatId: 'c1' })]
    expect(latestChatStash(list, 'c1')?.id).toBe('mine')
    expect(latestChatStash(list)?.id).toBe('other')
  })
})
