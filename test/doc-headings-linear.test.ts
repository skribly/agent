/*
 * Tests that the title of a Markdown file and the fields of a decision record are read in linear time: a heading with a
 * long run of blanks, a title with many unclosed `[`, many blank lines before a field. A heading pattern with blanks
 * on both sides of the closing hashes took 21 s for 4 KB of blanks.
 */
import { describe, expect, it } from 'vitest'
import { adrRecord, docTitle } from '../src/shared/documents'

const millis = (fn: () => unknown): number => {
  const started = Date.now()
  fn()
  return Date.now() - started
}

describe('document titles in linear time', () => {
  it('reads a heading with 100 KB of blanks in well under a second', () => {
    expect(millis(() => docTitle('x.md', `# a${' '.repeat(100_000)}b`))).toBeLessThan(1000)
    expect(millis(() => docTitle('x.md', `## a${' '.repeat(100_000)}b`))).toBeLessThan(1000)
    expect(
      millis(() => adrRecord('adr/0001-a.md', `# a${' \t'.repeat(50_000)}\n\n## Status\n\nAccepted`))
    ).toBeLessThan(1000)
  })

  it('reads a title with 100 KB of unclosed link openers in well under a second', () => {
    expect(millis(() => docTitle('x.md', `# ${'['.repeat(100_000)}`))).toBeLessThan(1000)
    expect(millis(() => docTitle('x.md', `# ${'[a'.repeat(50_000)} ${')'.repeat(10)}`))).toBeLessThan(1000)
  })

  it('reads 100 KB of blank lines before a field in well under a second', () => {
    expect(millis(() => adrRecord('adr/0001-a.md', `# T\n${'\n'.repeat(100_000)}Status: Accepted`))).toBeLessThan(1000)
  })

  it('still cuts closing hashes, blanks and links', () => {
    expect(docTitle('x.md', '# Title ##  ')).toBe('Title')
    expect(docTitle('x.md', '#   Title with [a link](https://x.test) and ![img](y.png)  #')).toBe(
      'Title with a link and img'
    )
    expect(docTitle('x.md', '# [a](b')).toBe('[a](b')
  })
})
