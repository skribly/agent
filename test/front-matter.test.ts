/*
 * Tests the shared front matter reader: the plain case, a byte order mark, Windows and old Mac line endings, spaces
 * after a fence, quoted values, folded and literal blocks, an empty block, a missing close, a body that holds `---`
 * and a very long file. Also checks that the skill description reads a folded value.
 */
import { describe, expect, it } from 'vitest'
import { frontMatterDescription } from '../src/main/services/agent-tools'
import { parseFrontMatter } from '../src/shared/front-matter'

const fields = (text: string) => parseFrontMatter(text)?.fields

describe('parseFrontMatter', () => {
  it('reads plain fields and returns the body after the closing fence', () => {
    const fm = parseFrontMatter('---\nname: a\ndescription: Does x\n---\nbody\n')
    expect(fm?.fields).toEqual({ name: 'a', description: 'Does x' })
    expect(fm?.body).toBe('body\n')
  })

  it('reads a byte order mark, Windows and old Mac line endings and spaces after a fence', () => {
    expect(fields('\ufeff---\nname: a\n---\n')).toEqual({ name: 'a' })
    expect(fields('---\r\nname: a\r\ndescription: x\r\n---\r\nbody')).toEqual({ name: 'a', description: 'x' })
    expect(fields('---\rname: a\r---\rbody')).toEqual({ name: 'a' })
    expect(fields('---  \nname: a\n---  \n')).toEqual({ name: 'a' })
  })

  it('removes one pair of matching quotes and keeps an apostrophe', () => {
    expect(fields("---\na: \"Runs tests\"\nb: 'x'\nc: Don't stop\n---\n")).toEqual({
      a: 'Runs tests',
      b: 'x',
      c: "Don't stop"
    })
  })

  it('reads folded and literal blocks', () => {
    expect(fields('---\ndescription: >\n  Does x\n  and y\nname: a\n---\n')).toEqual({
      description: 'Does x and y',
      name: 'a'
    })
    expect(fields('---\ndescription: |-\n  line one\n  line two\n---\n')).toEqual({
      description: 'line one\nline two'
    })
  })

  it('returns null without front matter or without a closing fence', () => {
    expect(parseFrontMatter('# title\n')).toBeNull()
    expect(parseFrontMatter('---\nname: a\nbody')).toBeNull()
    expect(parseFrontMatter('')).toBeNull()
  })

  it('reads an empty block and stops at the first closing fence', () => {
    expect(fields('---\n---\nbody')).toEqual({})
    expect(parseFrontMatter('---\nname: a\n---\nbody\n---\nmore')?.body).toBe('body\n---\nmore')
  })

  it('reads a very long file in a short time', () => {
    const started = Date.now()
    expect(parseFrontMatter(`---\nname: a\n---\n${'line\n'.repeat(200_000)}`)?.fields).toEqual({ name: 'a' })
    expect(Date.now() - started).toBeLessThan(1000)
  })
})

describe('frontMatterDescription', () => {
  it('reads a folded description and one behind a byte order mark', () => {
    expect(frontMatterDescription('---\nname: x\ndescription: >\n  Runs the tests\n  quickly\n---\n')).toBe(
      'Runs the tests quickly'
    )
    expect(frontMatterDescription('\ufeff---\nname: x\ndescription: Runs tests\n---\n')).toBe('Runs tests')
  })
})

describe('parseFrontMatter edges', () => {
  it('returns null for empty input, a lone fence and a block that never closes', () => {
    for (const text of ['', '---', '---\n', '---\nname: a\n']) expect(parseFrontMatter(text)).toBeNull()
  })

  it('keeps unicode values and a value of 2 MB, and reads an empty block', () => {
    expect(fields('---\ndescription: "日本語 😀 żółć"\n---\n')).toEqual({ description: '日本語 😀 żółć' })
    expect(fields(`---\ndescription: ${'x'.repeat(2_000_000)}\n---\n`)?.description).toHaveLength(2_000_000)
    expect(parseFrontMatter('---\n---\nbody')).toEqual({ fields: {}, body: 'body' })
  })

  it('stops reading after 2000 lines: a block that long is not front matter', () => {
    expect(parseFrontMatter(`---\n${'k: v\n'.repeat(5000)}---\n`)).toBeNull()
  })

  it('does not let a key named like an Object.prototype property change the result', () => {
    const result = parseFrontMatter('---\n__proto__: x\nconstructor: y\n---\n')
    expect(result?.fields.constructor).toBe('y')
    expect(Object.getPrototypeOf(result?.fields)).toBe(Object.prototype)
  })
})
