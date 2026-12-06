/*
 * The prompt that hands a chat from one agent to another: the same thread, a trimmed transcript, and the next message.
 */
import { describe, expect, it } from 'vitest'
import {
  formatTranscript,
  handoffPrompt,
  handoffSummary,
  hasTranscript,
  HANDOFF_CHAR_LIMIT
} from '../src/shared/session-handoff'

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

  it('summarises the goal, the last turn, changed files, open tasks and commands', () => {
    const messages = [
      { role: 'user', text: 'Napraw logowanie\n\n📎 log.txt' },
      { role: 'tool', text: 'Edit: src/login.ts' },
      { role: 'tool', text: 'edycja: src/a.ts, src/b.ts' },
      { role: 'tool', text: 'Edit: src/login.ts' },
      { role: 'tool', text: 'Bash: npm test' },
      { role: 'agent', text: 'Poprawione, testy przechodzą.' }
    ]
    const summary = handoffSummary(messages, {
      goal: { text: 'Działające logowanie', status: 'active' },
      todos: [
        { content: 'Dodać test', status: 'pending' },
        { content: 'Gotowe', status: 'completed' }
      ]
    })
    expect(summary).toBe(
      [
        '- Cel: Działające logowanie',
        '- Ostatnia prośba osoby: Napraw logowanie',
        '- Ostatnia odpowiedź: Poprawione, testy przechodzą.',
        '- Zmienione pliki: src/login.ts, src/a.ts, src/b.ts',
        '- Otwarte zadania: Dodać test',
        '- Ostatnie polecenia: npm test'
      ].join('\n')
    )
    const prompt = handoffPrompt({ from: 'Claude Code', to: 'Codex', messages, next: 'Dalej' })
    expect(prompt).toContain('Podsumowanie dla Ciebie:\n- Ostatnia prośba osoby: Napraw logowanie')
    expect(prompt).toContain('Pełny zapis rozmowy:')
  })

  it('leaves the summary out when the chat holds nothing to summarise', () => {
    expect(handoffSummary([{ role: 'tool', text: 'Read: a.ts' }])).toBe('')
  })
})
