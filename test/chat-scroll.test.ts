/*
 * Tests when a chat thread follows its end: it stays with a streaming answer, stops when the person scrolls up, and
 * starts again at the end, after a sent or queued message and in another chat.
 */
import { describe, expect, it } from 'vitest'
import { followsAfterChange, followsAfterScroll, nearEnd } from '../src/shared/chat-scroll'

const box = (scrollTop: number, scrollHeight = 2000) => ({ scrollTop, scrollHeight, clientHeight: 500 })
const thread = (sent: number, queued = 0, id = 'a') => ({ id, sent, queued })

describe('following the end of a chat', () => {
  it('counts a small distance as the end', () => {
    expect([nearEnd(box(1500)), nearEnd(box(1452)), nearEnd(box(1451))]).toEqual([true, true, false])
    expect(nearEnd(box(0, 300))).toBe(true)
  })

  it('stops when the person scrolls up and starts again at the end', () => {
    expect(followsAfterScroll(true, 1500, box(900))).toBe(false)
    expect(followsAfterScroll(false, 900, box(1100))).toBe(false)
    expect(followsAfterScroll(false, 1100, box(1500))).toBe(true)
  })

  it('keeps following when the thread grew before its own scroll event arrived', () => {
    expect(followsAfterScroll(true, 1400, box(1500, 2600))).toBe(true)
  })

  it('leaves the view alone while an answer streams, and follows a new message, a queued one and another chat', () => {
    expect(followsAfterChange(false, thread(2), thread(2))).toBe(false)
    expect(followsAfterChange(true, thread(2), thread(2))).toBe(true)
    expect(followsAfterChange(false, thread(2), thread(3))).toBe(true)
    expect(followsAfterChange(false, thread(2), thread(2, 1))).toBe(true)
    expect(followsAfterChange(false, thread(2, 1), thread(2))).toBe(false)
    expect(followsAfterChange(false, thread(2), thread(2, 0, 'b'))).toBe(true)
    expect(followsAfterChange(false, undefined, thread(2))).toBe(true)
  })
})
