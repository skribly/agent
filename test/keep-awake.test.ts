/*
 * Tests for the rule that keeps the computer awake while agents work (src/shared/keep-awake.ts).
 */
import { describe, expect, it } from 'vitest'
import { shouldKeepAwake } from '../src/shared/keep-awake'

describe('shouldKeepAwake', () => {
  it('is off while the setting is off', () => {
    expect(shouldKeepAwake(false, ['working'], 1)).toBe(false)
  })

  it('is on while a session works or starts', () => {
    expect(shouldKeepAwake(true, ['idle', 'working'], 0)).toBe(true)
    expect(shouldKeepAwake(true, ['starting'], 0)).toBe(true)
  })

  it('is on while a chat answers', () => {
    expect(shouldKeepAwake(true, [], 2)).toBe(true)
  })

  it('is off when nothing works', () => {
    expect(shouldKeepAwake(true, ['idle', 'done', 'blocked', 'exited'], 0)).toBe(false)
  })
})
