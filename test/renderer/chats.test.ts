/*
 * Tests renderer chat persistence and restoration behavior.
 * The tests verify cleanup of busy chats and trimming of long message histories.
 */

import { describe, expect, it, vi } from 'vitest'

vi.mock('../../src/renderer/src/lib/api', () => ({ api: {}, on: () => () => undefined }))

const { chatsToSave, restoreChats } = await import('../../src/renderer/src/store/chats')
const chat = {
  id: 'c',
  agent: 'claude',
  cwd: '/x',
  title: 't',
  allowEdits: false,
  busy: true,
  sessionId: 's',
  messages: [
    { role: 'user', text: 'hi' },
    { role: 'agent', text: '' }
  ]
} as never

describe('chat persistence', () => {
  it('returns a busy chat stopped, without its empty reply, and keeps the session', () => {
    const [restored] = restoreChats([chat])
    expect(restored.busy).toBe(false)
    expect(restored.messages).toHaveLength(1)
    expect(restored.sessionId).toBe('s')
  })

  it('ignores a damaged file', () => {
    expect(restoreChats(null as never)).toEqual([])
  })

  it('keeps only the end of a long chat', () => {
    const long = {
      ...(chat as object),
      messages: Array.from({ length: 250 }, (_, i) => ({ role: 'user', text: String(i) }))
    } as never
    const [saved] = chatsToSave([long])
    expect(saved.messages).toHaveLength(200)
    expect(saved.messages[199].text).toBe('249')
  })
})
