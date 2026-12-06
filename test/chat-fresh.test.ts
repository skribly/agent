/*
 * Tests the fresh agent context of a chat: one marker at the end of a non-empty thread, never twice in a row, and the
 * messages after the last marker for a hand-off or a replay.
 */
import { describe, expect, it } from 'vitest'
import { FRESH_TEXT, isFresh, sinceFresh, startFresh } from '../src/shared/chat-fresh'

const marker = { role: 'tool', text: FRESH_TEXT, fresh: true }
const thread = [
  { role: 'user', text: 'one' },
  { role: 'agent', text: 'two' }
]

describe('fresh chat context', () => {
  it('adds one marker to a non-empty thread only', () => {
    const once = startFresh(thread, marker)
    expect(once).toHaveLength(3)
    expect(isFresh(once.at(-1))).toBe(true)
    expect(startFresh(once, marker)).toHaveLength(3)
    expect(startFresh([], marker)).toEqual([])
  })

  it('keeps only the messages after the last marker', () => {
    const later = [...startFresh(thread, marker), { role: 'user', text: 'three' }]
    expect(sinceFresh(later)).toEqual([{ role: 'user', text: 'three' }])
    expect(sinceFresh(thread)).toEqual(thread)
    expect(sinceFresh([...later, marker])).toEqual([])
  })
})
