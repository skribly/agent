/*
 * Tests for the list of closed editor tabs (src/shared/closed-tabs.ts).
 */
import { describe, expect, it } from 'vitest'
import { MAX_CLOSED_TABS, pushClosed } from '../src/shared/closed-tabs'

describe('pushClosed', () => {
  it('adds the closed tab at the end', () => {
    expect(pushClosed([{ id: 'a' }], { id: 'b' }).map((t) => t.id)).toEqual(['a', 'b'])
  })

  it('keeps a tab once, at the end, when it is closed again', () => {
    expect(pushClosed([{ id: 'a' }, { id: 'b' }], { id: 'a' }).map((t) => t.id)).toEqual(['b', 'a'])
  })

  it('forgets the oldest tab above the limit', () => {
    let list: { id: string }[] = []
    for (let i = 0; i < MAX_CLOSED_TABS + 3; i++) list = pushClosed(list, { id: `t${i}` })
    expect(list).toHaveLength(MAX_CLOSED_TABS)
    expect(list[0].id).toBe('t3')
  })

  it('does not change the input list', () => {
    const list = [{ id: 'a' }]
    pushClosed(list, { id: 'b' })
    expect(list).toHaveLength(1)
  })
})
