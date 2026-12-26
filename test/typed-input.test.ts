/*
 * Tests what the app knows about a prompt somebody typed into a pane and did not send. Text counts until Enter, Ctrl+C or
 * Ctrl+U sends or clears it, or until every character is deleted. A new line inside the prompt, a pasted text, a choice from
 * a list, a recalled prompt and a key the app cannot follow keep it counted, what a terminal answers by itself never counts,
 * and keys that answer a dialog are left out.
 */
import { describe, expect, it } from 'vitest'
import { TypedInput } from '../src/main/services/typed-input'

const PROMPT = { dialog: false, working: false }
const after = (...keys: string[]): boolean => {
  const input = new TypedInput()
  for (const key of keys) input.feed(key, PROMPT, 1)
  return input.pending
}

describe('a prompt that was typed and not sent', () => {
  it.each([
    ['nothing', [], false],
    ['a word', ['a', 'b'], true],
    ['Enter', ['a', '\r'], false],
    ['Ctrl+C', ['a', '\u0003'], false],
    ['Ctrl+U', ['a', '\u0015'], false],
    ['every character deleted', ['ż', '🙂', '\u007f', '\u007f'], false],
    ['one character left', ['a', 'b', '\u007f'], true],
    ['typed again after Enter', ['a', '\r', 'b'], true],
    ['a new line with a backslash', ['a\\', '\r'], true],
    ['a new line with Alt+Enter', ['a', '\u001b\r'], true],
    ['Ctrl+U on the second line', ['a', '\n', 'b', '\u0015'], true],
    ['Ctrl+U after the cursor moved', ['a', 'b', '\u001b[D', '\u0015'], true],
    ['Enter after the cursor moved', ['a', 'b', '\u001b[D', '\r'], false],
    ['a paste with line breaks', ['\u001b[200~a\rb\r\u001b[201~'], true],
    ['a paste in two parts', ['\u001b[200~a\r', 'b\r', '\u001b[201~'], true],
    ['a paste and Enter', ['\u001b[200~a\rb\u001b[201~', '\r'], false],
    ['Enter that takes a file from the list', ['@sr', '\r'], true],
    ['Enter after the file was taken', ['@sr', '\r', '\r'], false],
    ['Enter that may complete a command', ['/mod', '\r'], true],
    ['a recalled prompt', ['\u001b[A'], true],
    ['a recalled prompt chosen with Enter', ['\u001b[A', '\r'], true],
    ['a suggestion taken with the right arrow', ['\u001b[C'], true],
    ['Tab', ['\t'], true],
    ['Escape, which may bring a prompt back', ['\u001b'], true],
    ['a new prompt after Escape', ['\u001b', 'a', '\r'], false],
    ['a search in the history', ['\u0012', 'a', '\r'], true],
    ['an unknown key', ['\u001b[13;5u'], true],
    ['Shift+Tab', ['\u001b[Z'], false],
    ['the left arrow in an empty prompt', ['\u001b[D'], false]
  ])('%s', (_name, keys, pending) => {
    expect(after(...keys)).toBe(pending)
  })

  it('leaves out what a terminal answers by itself', () => {
    const answers = [
      '\u001b[I',
      '\u001b[O',
      '\u001b[12;40R',
      '\u001b[?1;2c',
      '\u001b[>0;276;0c',
      '\u001b[<0;10;5M',
      '\u001b[<0;10;5m',
      '\u001b]11;rgb:0000/0000/0000\u001b\\',
      '\u001bP1$r0m\u001b\\',
      '\u001b[?2026;2$y'
    ]
    expect(after(...answers)).toBe(false)
    expect(after('a', ...answers)).toBe(true)
    const input = new TypedInput()
    input.feed(answers.join(''), PROMPT, 9)
    expect(input.at).toBe(0)
  })

  it('knows nothing about a pane it was attached to until something is sent', () => {
    const input = new TypedInput(true)
    expect(input.pending).toBe(true)
    input.feed('\r', PROMPT, 1)
    expect(input.pending).toBe(false)
  })

  it('leaves the answer to a dialog out and keeps the prompt behind it', () => {
    const dialog = { dialog: true, working: false }
    const input = new TypedInput()
    input.feed('1', dialog, 5)
    expect([input.pending, input.at]).toEqual([false, 0])
    input.feed('half', PROMPT, 6)
    input.feed('\r', dialog, 7)
    input.feed('\u0003', dialog, 7)
    expect(input.pending).toBe(true)
  })

  it('does not trust Ctrl+C while the agent works', () => {
    const input = new TypedInput()
    input.feed('half', PROMPT, 1)
    input.feed('\u0003', { dialog: false, working: true }, 2)
    expect(input.pending).toBe(true)
  })

  it('notes when a key was last typed and when the mode of the agent may have changed', () => {
    const input = new TypedInput()
    input.feed('a', PROMPT, 5)
    expect([input.at, input.modeAt]).toEqual([5, 0])
    input.feed('\u001b[Z', PROMPT, 8)
    expect([input.at, input.modeAt]).toEqual([8, 8])
  })
})
