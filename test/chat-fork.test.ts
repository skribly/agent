/*
 * Tests of forking a chat from a chosen message: the new session keeps the
 * earlier turns, including that message, and the title marks the copy.
 */
import { describe, expect, it } from 'vitest'
import { forkMessages, forkTitle } from '../src/shared/chat-fork'

const msgs = [
  { role: 'user' as const, text: 'First' },
  { role: 'agent' as const, text: 'Ok' },
  { role: 'user' as const, text: 'Second' },
  { role: 'agent' as const, text: 'Done' }
]

describe('chat fork', () => {
  it('keeps turns up to and including the chosen message', () => {
    expect(forkMessages(msgs, 1)).toEqual(msgs.slice(0, 2))
    expect(forkMessages(msgs, 2)).toEqual(msgs.slice(0, 3))
    expect(forkMessages(msgs, 0)).toEqual([msgs[0]])
    expect(forkMessages([], 0)).toBeUndefined()
    expect(forkMessages(msgs, 99)).toBeUndefined()
  })

  it('drops an empty trailing agent placeholder', () => {
    expect(forkMessages([...msgs, { role: 'agent', text: '' }], 4)).toEqual(msgs)
  })

  it('marks the title of the forked session', () => {
    expect(forkTitle('Auth')).toBe('Auth (rozwidlenie)')
    expect(forkTitle('Auth (rozwidlenie)')).toBe('Auth (rozwidlenie)')
    expect(forkTitle('  ')).toBe('Rozwidlenie')
  })
})
