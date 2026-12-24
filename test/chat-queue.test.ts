/*
 * Tests of the chat queue helpers: moving a waiting message up or down within the queue, taking one out by its
 * place, and adding the attached file paths to a message sent into a running turn.
 */
import { describe, expect, it } from 'vitest'
import { moveQueued, takeQueuedAt, withQueuedFiles } from '../src/shared/chat-queue'

describe('moveQueued', () => {
  it('moves a message up and down', () => {
    expect(moveQueued(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b'])
    expect(moveQueued(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
  })

  it('keeps the queue when the move leaves it', () => {
    const queue = ['a', 'b']
    expect(moveQueued(queue, 0, -1)).toBe(queue)
    expect(moveQueued(queue, 1, 1)).toBe(queue)
    expect(moveQueued(queue, 5, -1)).toBe(queue)
  })
})

describe('takeQueuedAt', () => {
  it('takes the message at its place and keeps the order of the rest', () => {
    expect(takeQueuedAt(['a', 'b', 'c'], 1)).toEqual({ item: 'b', rest: ['a', 'c'] })
  })

  it('takes nothing for a place outside the queue', () => {
    expect(takeQueuedAt(['a'], 3)).toEqual({ item: undefined, rest: ['a'] })
    expect(takeQueuedAt(['a'], -1)).toEqual({ item: undefined, rest: ['a'] })
  })
})

describe('withQueuedFiles', () => {
  it('adds the attached files the way a sent message lists them', () => {
    expect(withQueuedFiles('look', ['/p/a.ts'])).toBe('look\n\nAttached files:\n- /p/a.ts')
    expect(withQueuedFiles('', ['/p/a.ts'])).toBe('Attached files:\n- /p/a.ts')
    expect(withQueuedFiles('look', [])).toBe('look')
  })
})
