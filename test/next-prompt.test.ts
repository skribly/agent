/*
 * Tests the on-request suggestion of the next chat message.
 */
import { describe, expect, it } from 'vitest'
import {
  MAX_SUGGESTION,
  MAX_TURN_CHARS,
  canSuggest,
  nextPromptRequest,
  parseSuggestion,
  recentTurns
} from '../src/shared/next-prompt'

const turns = [
  { role: 'user', text: 'Fix the login' },
  { role: 'tool', text: 'Edit src/a.ts' },
  { role: 'agent', text: 'Done, the guard is back.' }
]

describe('next prompt', () => {
  it('keeps the last user and agent turns, cut', () => {
    const long = [{ role: 'user', text: 'x'.repeat(MAX_TURN_CHARS + 5) }]
    expect(recentTurns(long)[0]?.text).toHaveLength(MAX_TURN_CHARS + 1)
    expect(recentTurns(turns).map((t) => t.role)).toEqual(['user', 'agent'])
  })
  it('suggests only after an agent answer', () => {
    expect(canSuggest(turns)).toBe(true)
    expect(canSuggest(turns.slice(0, 1))).toBe(false)
    expect(canSuggest([])).toBe(false)
  })
  it('asks for one read-only line', () => {
    const p = nextPromptRequest(turns, 'Ship login')
    expect(p).toContain('Nie zmieniaj plików')
    expect(p).toContain('Cel sesji: Ship login')
    expect(p).toContain('Agent: Done, the guard is back.')
    expect(p).not.toContain('Edit src/a.ts')
  })
  it('reads one clean line back', () => {
    expect(parseSuggestion('\n  Propozycja: „Add a test for it”\nmore')).toBe('Add a test for it')
    expect(parseSuggestion('"Run the tests"')).toBe('Run the tests')
    expect(parseSuggestion('a'.repeat(MAX_SUGGESTION + 20))).toHaveLength(MAX_SUGGESTION)
    expect(parseSuggestion('')).toBe('')
  })
})
