/*
 * The privacy document keeps one final newline when it ends with newlines.
 * Final newlines are read from the end in one pass.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../scripts/privacy-doc.mjs', import.meta.url), 'utf8')
const collapseFinalNewlines = new Function(
  `${source.slice(source.indexOf('function collapseFinalNewlines('), source.indexOf('export function renderDoc('))}
return collapseFinalNewlines`
)() as (text: string) => string

describe('final newlines of the privacy document', () => {
  it('keeps the same final newline as the earlier pattern', () => {
    expect(source.includes('collapseFinalNewlines(out.join(')).toBe(true)
    for (const text of ['', '\n', '\n\n', 'a', 'a\n', 'a\n\nb\n\n', 'a\r\n', 'a\n ']) {
      expect(collapseFinalNewlines(text)).toBe(text.replace(/\n+$/, '\n'))
    }
  })

  it('reads a document with many newlines once', () => {
    const text = `a${'\n'.repeat(100_000)}b`
    const started = Date.now()
    expect(collapseFinalNewlines(text) === text).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
