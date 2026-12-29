/*
 * Editor rules write their description and file patterns on one line.
 * Line breaks and the spaces around them become one space; each run of white space is read once.
 */
import { describe, expect, it } from 'vitest'
import { serializeMdc } from '../src/main/services/cursor'

describe('editor rules on one line', () => {
  it('joins lines as before and keeps other spaces', () => {
    for (const text of ['one  two\n three', 'a\t\r\n\n b', '\n a \n', 'a\rb  c', 'a \u00a0 b\u2028c']) {
      const expected = text.replace(/\s*\n\s*/g, ' ').trim()
      expect(serializeMdc({ description: text, globs: text, alwaysApply: false, body: 'body' })).toBe(
        `---\ndescription: ${expected}\nglobs: ${expected}\nalwaysApply: false\n---\nbody\n`
      )
    }
  })

  it('reads a long run of spaces once', () => {
    const text = `one${' '.repeat(100_000)}two`
    const started = Date.now()
    expect(serializeMdc({ description: text, globs: '*', alwaysApply: false, body: 'body\n' })).toContain(
      `description: ${text}\n`
    )
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
