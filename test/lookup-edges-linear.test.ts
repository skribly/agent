/*
 * Tests that the translation lookup splits a parenthesised suffix and the punctuation at the edges in one pass. The
 * patterns `/^(.*\p{L}.*?)(\s*\([^()]*\))$/u` and `/^([\s·—–:,)(]*)(.*?\p{L}.*?)([\s:.…(·—–,]*)$/u` took about
 * 3 s and 5 s for 80 KB.
 */
import { describe, expect, it } from 'vitest'
import { edgeParts, parenSuffix } from '../src/renderer/src/i18n/lookup'

describe('translation lookup parts in one pass', () => {
  it('reads 200 KB in well under a second', () => {
    const started = Date.now()
    parenSuffix(`${'a'.repeat(200_000)} (`)
    edgeParts(`a${' '.repeat(200_000)}x`)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('keeps the parts the old patterns found', () => {
    expect(parenSuffix('Save  (all)')).toEqual(['Save', '  (all)'])
    expect(parenSuffix('Save (a) (b)')).toEqual(['Save (a)', ' (b)'])
    expect(parenSuffix('(all)')).toBeNull()
    expect(parenSuffix('Save (all) ')).toBeNull()
    expect(edgeParts('  Save  ')).toEqual(['  ', 'Save', '  '])
    expect(edgeParts('(Save)')).toEqual(['(', 'Save)', ''])
    expect(edgeParts('123')).toBeNull()
  })
})
