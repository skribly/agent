/*
 * Tests of recalling earlier prompts in the chat composer: the history from the user messages and the queue,
 * attachment lines left out, repeats kept once, the cap, and stepping up and down back to the draft.
 */
import { describe, expect, it } from 'vitest'
import { PROMPT_HISTORY_MAX, promptHistory, promptOfMessage, stepPromptHistory } from '../src/shared/prompt-history'

const user = (text: string) => ({ role: 'user', text })
const agent = (text: string) => ({ role: 'agent', text })

describe('promptOfMessage', () => {
  it('drops the attachment lines under a prompt', () => {
    expect(promptOfMessage('Fix the test\n\n📎 a.ts\n📎 b.ts')).toBe('Fix the test')
  })

  it('keeps a message that is only attachments out of the history', () => {
    expect(promptHistory([user('📎 a.ts')])).toEqual([])
  })

  it('keeps an attachment-looking line inside the prompt', () => {
    expect(promptOfMessage('📎 first\nsecond')).toBe('📎 first\nsecond')
  })
})

describe('promptHistory', () => {
  it('lists the user prompts oldest first and skips other roles', () => {
    expect(promptHistory([user('one'), agent('answer'), { role: 'tool', text: 'x' }, user('two')])).toEqual([
      'one',
      'two'
    ])
  })

  it('adds the queued messages after the sent ones', () => {
    expect(promptHistory([user('one')], [{ text: 'queued' }])).toEqual(['one', 'queued'])
  })

  it('keeps a repeated prompt once, at its newest place', () => {
    expect(promptHistory([user('a'), user('b'), user('a')])).toEqual(['b', 'a'])
  })

  it('caps the history', () => {
    const many = Array.from({ length: PROMPT_HISTORY_MAX + 5 }, (_, i) => user(`p${i}`))
    const history = promptHistory(many)
    expect(history).toHaveLength(PROMPT_HISTORY_MAX)
    expect(history.at(-1)).toBe(`p${PROMPT_HISTORY_MAX + 4}`)
  })
})

describe('stepPromptHistory', () => {
  const history = ['a', 'b', 'c']

  it('starts at the newest prompt on up', () => {
    expect(stepPromptHistory(history, null, 'up', '')).toEqual({ at: 2, text: 'c' })
  })

  it('goes older on up and stops at the oldest', () => {
    expect(stepPromptHistory(history, 2, 'up', '')).toEqual({ at: 1, text: 'b' })
    expect(stepPromptHistory(history, 0, 'up', '')).toEqual({ at: 0, text: 'a' })
  })

  it('goes newer on down and returns the draft past the newest', () => {
    expect(stepPromptHistory(history, 1, 'down', '')).toEqual({ at: 2, text: 'c' })
    expect(stepPromptHistory(history, 2, 'down', 'draft')).toEqual({ at: null, text: 'draft' })
  })

  it('does nothing on down while not browsing, or with no history', () => {
    expect(stepPromptHistory(history, null, 'down', '')).toBeUndefined()
    expect(stepPromptHistory([], null, 'up', '')).toBeUndefined()
  })
})
