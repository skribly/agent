/*
 * Tests of rewinding a chat to a chosen user message: later turns are dropped,
 * the prompt returns, a worktree restore is blocked when another chat uses the
 * same tree, and a rewound history can be prepended to the next prompt. userTurns gives the same turn as
 * userTurnIndex for every message.
 */
import { describe, expect, it } from 'vitest'
import {
  historyPreamble,
  otherChatUsesTree,
  parseHead,
  rewindChat,
  userTurnIndex,
  userTurns,
  withRewindHistory
} from '../src/shared/chat-rewind'

const msgs = [
  { role: 'user' as const, text: 'First', head: 'aaa1111' },
  { role: 'agent' as const, text: 'Ok' },
  { role: 'user' as const, text: 'Second\n\n📎 note.txt', head: 'bbb2222' },
  { role: 'agent' as const, text: 'Done' }
]

describe('chat rewind', () => {
  it('finds the user turn and drops later messages', () => {
    expect(userTurnIndex(msgs, 3)).toBe(2)
    expect(rewindChat(msgs, 2)).toEqual({
      messages: msgs.slice(0, 2),
      prompt: 'Second',
      head: 'bbb2222'
    })
    expect(rewindChat(msgs, 0)?.messages).toEqual([])
    expect(rewindChat([], 0)).toBeUndefined()
  })

  it('blocks a worktree restore when another chat uses the same folder', () => {
    const chats = [
      { id: 'a', cwd: '/tmp/proj' },
      { id: 'b', cwd: '/tmp/proj' }
    ]
    expect(otherChatUsesTree(chats, 'a', '/tmp/proj')).toBe(true)
    expect(otherChatUsesTree(chats, 'a', '/tmp/other')).toBe(false)
    expect(parseHead('deadbeef')).toBe('deadbeef')
    expect(parseHead('not a sha')).toBeUndefined()
  })

  it('prepends the remaining history only after a rewind', () => {
    expect(withRewindHistory('Go on.', msgs.slice(0, 2), false)).toBe('Go on.')
    expect(historyPreamble(msgs.slice(0, 2))).toContain('User: First')
    expect(withRewindHistory('Go on.', msgs.slice(0, 2), true)).toMatch(/Earlier conversation[\s\S]*Go on\.$/)
  })
})

describe('userTurns', () => {
  it('answers userTurnIndex for every message in one pass', () => {
    const roles = ['agent', 'user', 'tool', 'agent', 'error', 'user', 'agent', 'user'] as const
    const chain = roles.map((role, i) => ({ role, text: `m${i}` }))
    expect(userTurns(chain)).toEqual(chain.map((_, i) => userTurnIndex(chain, i)))
    expect(userTurns(chain)).toEqual([undefined, 1, 1, 1, 1, 5, 5, 7])
    expect(userTurns([])).toEqual([])
  })
})
