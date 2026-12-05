/*
 * The prompt that hands a chat from one agent to another: the same thread, a trimmed transcript, and the next message.
 */
import { describe, expect, it } from 'vitest'
import { formatTranscript, handoffPrompt, hasTranscript, HANDOFF_CHAR_LIMIT } from '../src/shared/session-handoff'

const talk = [
  { role: 'user', text: 'Zrób plan' },
  { role: 'agent', text: 'Oto plan.' },
  { role: 'tool', text: '' },
  { role: 'agent', text: '  ' }
]

describe('session handoff', () => {
  it('skips empty lines and names the speakers', () => {
    expect(hasTranscript(talk)).toBe(true)
    expect(hasTranscript([{ role: 'agent', text: '  ' }])).toBe(false)
    expect(formatTranscript(talk)).toBe('Osoba:\nZrób plan\n\nAgent:\nOto plan.')
  })

  it('keeps the end of a long transcript', () => {
    const messages = Array.from({ length: 80 }, (_, i) => ({ role: 'user', text: `m${i} ${'x'.repeat(300)}` }))
    const text = formatTranscript(messages)
    expect(text.startsWith('…\n\n')).toBe(true)
    expect(text.length).toBe(HANDOFF_CHAR_LIMIT)
    expect(text).toContain('m79')
    expect(text).not.toContain('m0 ')
  })

  it('wraps the next message after the transcript', () => {
    const prompt = handoffPrompt({
      from: 'Claude Code',
      to: 'Codex',
      messages: talk,
      next: 'Kontynuuj od tego miejsca.'
    })
    expect(prompt).toContain('zaczęła się z Claude Code')
    expect(prompt).toContain('kontynuowana z Codex')
    expect(prompt).toContain('Osoba:\nZrób plan')
    expect(prompt.endsWith('Kontynuuj od tego miejsca.')).toBe(true)
  })
})
