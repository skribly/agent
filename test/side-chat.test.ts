/*
 * Tests the side chat context, title, first prompt and the quote of an answer for the main thread.
 */
import { describe, expect, it } from 'vitest'
import {
  isSideNote,
  SIDE_TURNS,
  sideContext,
  sideNote,
  sidePrompt,
  sideResult,
  sideTitle
} from '../src/shared/side-chat'

describe('side chat', () => {
  it('keeps the last user and agent turns', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? 'agent' : 'user', text: `t${i}` }))
    const ctx = sideContext([...many, { role: 'tool', text: 'Bash ls' }])
    expect(ctx.split('\n\n')).toHaveLength(SIDE_TURNS)
    expect(ctx).not.toContain('Bash')
    expect(ctx.endsWith('Agent: t9')).toBe(true)
  })
  it('names the main thread', () => {
    expect(sideTitle('Login fix')).toBe('Pobocznie · Login fix')
    expect(sideNote('Login fix')).toContain('„Login fix”')
  })
  it('knows its note, also the one saved by an earlier version', () => {
    expect(isSideNote(sideNote('Login'), 'Login')).toBe(true)
    expect(isSideNote('Czat poboczny do „Login”. Nic stąd nie trafia do głównej rozmowy.', 'Login')).toBe(true)
    expect(isSideNote(sideNote('Login'), 'Logout')).toBe(false)
    expect(isSideNote('Bash ls', 'Login')).toBe(false)
  })
  it('quotes an answer whole under a lead, and nothing for an empty one', () => {
    expect(sideResult('\nTwo causes:\n\n- cache\n', 'From the side chat:')).toBe(
      'From the side chat:\n> Two causes:\n> \n> - cache\n\n'
    )
    const long = 'x'.repeat(50_000)
    expect(sideResult(long, 'A:')).toContain(long)
    expect(sideResult(' \n ', 'From the side chat:')).toBe('')
  })
  it('wraps the question with the context', () => {
    const p = sidePrompt({ of: 'c1', title: 'Login', context: 'Agent: done' }, 'Why?')
    expect(p).toContain('Agent: done')
    expect(p.endsWith('Pytanie:\nWhy?')).toBe(true)
    expect(sidePrompt({ of: 'c1', title: 'Login', context: '' }, 'Why?')).toBe('Why?')
  })
})

describe('parseSide', () => {
  it('keeps only a valid side link', async () => {
    const { parseSide } = await import('../src/shared/side-chat')
    expect(parseSide({ of: 'a', title: 'b', context: 'c' })).toEqual({ of: 'a', title: 'b', context: 'c' })
    expect(parseSide({ of: 1 })).toBeUndefined()
    expect(parseSide(null)).toBeUndefined()
  })
})
