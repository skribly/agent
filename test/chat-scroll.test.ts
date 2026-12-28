/*
 * Tests when a chat thread follows its end: it stays with a streaming answer, stops when the person scrolls up, and
 * starts again at the end, after a sent or queued message and in another chat. Also when a thread counts as opened, for
 * the setting that opens it at the last message.
 */
import { describe, expect, it } from 'vitest'
import { followsAfterChange, followsAfterScroll, nearEnd, opensThread } from '../src/shared/chat-scroll'
import { normalizePreferences } from '../src/shared/preferences'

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

describe('opening a chat at the last message', () => {
  it('counts another chat and loaded earlier turns as opened, not a first or a next message', () => {
    expect(opensThread(undefined, thread(3))).toBe(true)
    expect(opensThread(thread(3), thread(1, 0, 'b'))).toBe(true)
    expect(opensThread(thread(0), thread(4))).toBe(true)
    expect(opensThread(thread(0), thread(1))).toBe(false)
    expect(opensThread(thread(3), thread(4))).toBe(false)
    expect(opensThread(undefined, thread(0))).toBe(false)
  })

  it('is off unless chosen', () => {
    expect(normalizePreferences({}).chatOpensAt).toBe('end')
    expect(normalizePreferences({ chatOpensAt: 'last-message' }).chatOpensAt).toBe('last-message')
    expect(normalizePreferences({ chatOpensAt: 'top' }).chatOpensAt).toBe('end')
  })
})

describe('chat width', () => {
  it('keeps the standard width unless wide or full is stored', () => {
    expect(normalizePreferences({}).chatWidth).toBe('standard')
    expect(normalizePreferences({ chatWidth: 'wide' }).chatWidth).toBe('wide')
    expect(normalizePreferences({ chatWidth: 'full' }).chatWidth).toBe('full')
    expect(normalizePreferences({ chatWidth: 'huge' }).chatWidth).toBe('standard')
  })
})
