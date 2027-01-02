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
    expect(forkTitle('Auth')).toBe('Auth (kopia)')
    expect(forkTitle('Auth (kopia)')).toBe('Auth (kopia)')
    expect(forkTitle('  ')).toBe('Kopia')
  })
})

describe('forkTitle with long titles', () => {
  it('replaces an existing fork suffix in any case and keeps other suffixes', () => {
    expect(forkTitle('Auth  (KOPIA)  ')).toBe('Auth (kopia)')
    expect(forkTitle('Auth(kopia)')).toBe('Auth(kopia) (kopia)')
    expect(forkTitle('(kopia)')).toBe('(kopia) (kopia)')
  })

  it('reads a title with many spaces quickly', () => {
    const title = `a${' '.repeat(40_000)}b`
    const started = Date.now()
    expect(forkTitle(title)).toBe(`${title} (kopia)`)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})

describe('forkTitle across interface languages', () => {
  const en = { copy: 'copy', fallback: 'Copy' }

  it('uses the interface language suffix and fallback', () => {
    expect(forkTitle('Auth', en)).toBe('Auth (copy)')
    expect(forkTitle('  ', en)).toBe('Copy')
    expect(forkTitle('Plan', { copy: 'Kopie', fallback: 'Kopie' })).toBe('Plan (Kopie)')
  })

  it('recognises a copy of a copy in the same, Polish or another language', () => {
    expect(forkTitle('Auth (copy)', en)).toBe('Auth (copy)')
    expect(forkTitle('Auth  (COPY)  ', en)).toBe('Auth (copy)')
    expect(forkTitle('Auth (kopia)', en)).toBe('Auth (copy)')
    expect(forkTitle('Auth (Kopie)', en)).toBe('Auth (copy)')
    expect(forkTitle('Auth (copie)', en)).toBe('Auth (copy)')
    expect(forkTitle('Auth (cópia)', en)).toBe('Auth (copy)')
    expect(forkTitle('Auth (копія)', en)).toBe('Auth (copy)')
    expect(forkTitle('Auth (コピー)', en)).toBe('Auth (copy)')
    expect(forkTitle('Auth (副本)', en)).toBe('Auth (copy)')
    expect(forkTitle('Auth （副本）', en)).toBe('Auth (copy)')
    expect(forkTitle('Auth (نسخة)', en)).toBe('Auth (copy)')
    expect(forkTitle('Auth (copy)')).toBe('Auth (kopia)')
    expect(forkTitle('Auth (Kopie)')).toBe('Auth (kopia)')
  })

  it('recognises a copy made in a user or custom language', () => {
    expect(forkTitle('Auth (사본)', { copy: '사본', fallback: '사본' })).toBe('Auth (사본)')
    expect(forkTitle('Auth (사본)', { ...en, known: ['사본'] })).toBe('Auth (copy)')
  })
})
