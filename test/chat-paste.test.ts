/*
 * Tests of the large-paste rule: a long or many-line block becomes a file,
 * a short one stays in the prompt, and an explicit inline paste always stays in.
 */
import { describe, expect, it } from 'vitest'
import { LARGE_PASTE_CHARS, LARGE_PASTE_LINES, pasteFileName, shouldPasteAsFile } from '../src/shared/chat-paste'

describe('large paste', () => {
  it('keeps a short paste in the prompt', () => {
    expect(shouldPasteAsFile('hello')).toBe(false)
    expect(shouldPasteAsFile('line\n'.repeat(LARGE_PASTE_LINES - 2))).toBe(false)
    expect(shouldPasteAsFile('x'.repeat(LARGE_PASTE_CHARS - 1))).toBe(false)
  })

  it('turns a long or many-line paste into a file, unless asked to paste inline', () => {
    expect(shouldPasteAsFile('x'.repeat(LARGE_PASTE_CHARS))).toBe(true)
    expect(shouldPasteAsFile(`${'line\n'.repeat(LARGE_PASTE_LINES)}end`)).toBe(true)
    expect(shouldPasteAsFile('x'.repeat(LARGE_PASTE_CHARS), true)).toBe(false)
    expect(shouldPasteAsFile('', false)).toBe(false)
  })

  it('names the file with a date stamp', () => {
    expect(pasteFileName(new Date('2026-11-29T00:23:05.000Z'))).toMatch(/^paste-\d{4}-\d{2}-\d{2}-\d{6}\.txt$/)
  })
})
