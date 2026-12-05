/*
 * Tests the quiet view of a chat (runs of tool lines folded into one counted row) and the single tool log with the
 * number of the prompt each tool line answered.
 */
import { describe, expect, it } from 'vitest'
import { quietRows, toolLog } from '../src/shared/chat-activity'

const chat = [
  { role: 'tool', text: 'Read: setup' },
  { role: 'user', text: 'fix it' },
  { role: 'tool', text: 'Read: a.ts' },
  { role: 'tool', text: 'Edit: a.ts' },
  { role: 'agent', text: 'Done.' },
  { role: 'error', text: 'boom' },
  { role: 'tool', text: 'Bash: npm test' },
  { role: 'user', text: 'thanks' }
]

describe('chat activity', () => {
  it('folds each run of tool lines into one row and keeps every other message', () => {
    expect(quietRows(chat)).toEqual([
      { kind: 'tools', from: 0, count: 1 },
      { kind: 'message', index: 1 },
      { kind: 'tools', from: 2, count: 2 },
      { kind: 'message', index: 4 },
      { kind: 'message', index: 5 },
      { kind: 'tools', from: 6, count: 1 },
      { kind: 'message', index: 7 }
    ])
    expect(quietRows([])).toEqual([])
  })

  it('lists every tool line once with the prompt it answered', () => {
    expect(toolLog(chat)).toEqual([
      { index: 0, turn: 0, text: 'Read: setup' },
      { index: 2, turn: 1, text: 'Read: a.ts' },
      { index: 3, turn: 1, text: 'Edit: a.ts' },
      { index: 6, turn: 1, text: 'Bash: npm test' }
    ])
  })
})
