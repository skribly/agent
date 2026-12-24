/*
 * Tests the jump to the previous or next message of the person: from the end, from the middle of an answer, from a
 * message itself, and at both ends of the thread.
 */
import { describe, expect, it } from 'vitest'
import { turnTarget } from '../src/shared/chat-turns'

const tops = [14, 800, 2000]

describe('turnTarget', () => {
  it('goes up one message at a time', () => {
    expect(turnTarget(tops, 3500, 'prev')).toBe(2)
    expect(turnTarget(tops, 1990, 'prev')).toBe(1)
    expect(turnTarget(tops, 790, 'prev')).toBe(0)
    expect(turnTarget(tops, 4, 'prev')).toBeUndefined()
  })

  it('goes to the start of the current turn first when its answer is on screen', () => {
    expect(turnTarget(tops, 1200, 'prev')).toBe(1)
  })

  it('goes down one message at a time and then to the end', () => {
    expect(turnTarget(tops, 0, 'next')).toBe(0)
    expect(turnTarget(tops, 4, 'next')).toBe(1)
    expect(turnTarget(tops, 790, 'next')).toBe(2)
    expect(turnTarget(tops, 1990, 'next')).toBe('end')
  })

  it('does nothing in an empty thread', () => {
    expect(turnTarget([], 0, 'prev')).toBeUndefined()
    expect(turnTarget([], 0, 'next')).toBeUndefined()
  })
})
