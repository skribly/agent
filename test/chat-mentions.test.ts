/*
 * Tests composer mentions of sessions and pull requests.
 */
import { describe, expect, it } from 'vitest'
import {
  MAX_MENTIONS,
  addMention,
  dropTrigger,
  mentionContext,
  mentionLabel,
  mentionTrigger,
  shownWithMentions,
  type Mention
} from '../src/shared/chat-mentions'

const s: Mention = { kind: 'session', id: 'c1', title: 'Login' }
const pr: Mention = { kind: 'pr', number: 7, title: 'Fix', url: 'https://x/pull/7' }

describe('chat mentions', () => {
  it('opens the list only on a fresh @ or #', () => {
    expect(mentionTrigger('ask @')).toBe('@')
    expect(mentionTrigger('#')).toBe('#')
    expect(mentionTrigger('mail@')).toBeUndefined()
    expect(mentionTrigger('ask @x')).toBeUndefined()
    expect(dropTrigger('ask #')).toBe('ask ')
  })
  it('keeps chips unique and few', () => {
    expect(addMention([s], { ...s })).toHaveLength(1)
    let list: Mention[] = []
    for (let i = 0; i < 10; i++) list = addMention(list, { kind: 'pr', number: i, title: 't', url: 'u' })
    expect(list).toHaveLength(MAX_MENTIONS)
  })
  it('labels chips', () => {
    expect(mentionLabel(s)).toBe('@Login')
    expect(mentionLabel(pr)).toBe('#7 Fix')
  })
  it('builds the context block', () => {
    const ctx = mentionContext([s, pr], {
      c1: [
        { role: 'user', text: 'Fix login' },
        { role: 'tool', text: 'Bash' },
        { role: 'agent', text: 'Done' }
      ]
    })
    expect(ctx).toContain('Sesja „Login”')
    expect(ctx).toContain('Agent: Done')
    expect(ctx).not.toContain('Bash')
    expect(ctx).toContain('gh pr view 7')
    expect(mentionContext([], {})).toBe('')
  })
  it('shows chip names under the text', () => {
    expect(shownWithMentions('Look', [pr])).toBe('Look\n#7 Fix')
    expect(shownWithMentions('Look', [])).toBe('Look')
  })
})

describe('model mention', () => {
  it('keeps one model chip, outside the context block', async () => {
    const { mentionModel } = await import('../src/shared/chat-mentions')
    const a: Mention = { kind: 'model', id: 'opus', title: 'Opus' }
    const b: Mention = { kind: 'model', id: 'haiku', title: 'Haiku' }
    const list = addMention(addMention([pr], a), b)
    expect(list).toEqual([pr, b])
    expect(mentionModel(list)).toBe('haiku')
    expect(mentionLabel(b)).toBe('@model:Haiku')
    expect(mentionContext([b], {})).toBe('')
    expect(mentionContext(list, {})).toContain('#7')
  })
})
