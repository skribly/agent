/*
 * languageOf (src/main/services/git.ts) picks the editor language of a file from its extension through a plain object,
 * LANGS. A file whose extension is a property of Object.prototype, such as `notes.constructor`, must read as
 * `plaintext`, as any other unknown extension does.
 */
import { describe, expect, it } from 'vitest'
import { languageOf } from '../src/main/services/git'

describe('languageOf', () => {
  it('maps known extensions and falls back to plaintext', () => {
    expect(languageOf('src/a.ts')).toBe('typescript')
    expect(languageOf('Dockerfile')).toBe('dockerfile')
    expect(languageOf('a.unknownext')).toBe('plaintext')
    expect(languageOf('README')).toBe('plaintext')
  })

  it('reads an extension named like a property of Object.prototype as plaintext', () => {
    for (const file of ['notes.constructor', 'x.__proto__', 'a.toString', 'a.valueOf', 'dir/Makefile.constructor']) {
      expect(languageOf(file)).toBe('plaintext')
    }
  })
})
