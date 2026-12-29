/*
 * Tests that the README section check reads headings in one pass: `^## +(.+?)\s*$` took 25 s for a heading with
 * 100 KB of blanks.
 */
import { describe, expect, it } from 'vitest'
const { readmeHeadings } = (await import(new URL('../.tools/check-standard.mjs', import.meta.url).href)) as {
  readmeHeadings: (text: string) => Array<{ name: string; index: number }>
}

const millis = (fn: () => unknown): number => {
  const started = Date.now()
  fn()
  return Date.now() - started
}

describe('README headings in one pass', () => {
  it('reads a heading with 200 KB of blanks in well under a second', () => {
    expect(millis(() => readmeHeadings(`## a${' '.repeat(200_000)}b`))).toBeLessThan(1000)
  })

  it('keeps the headings the old pattern found', () => {
    expect(readmeHeadings('# Title\n## Install  \n## Usage\t\n##  \ntext\n##No').map((h) => h.name)).toEqual([
      'install',
      'usage',
      ' '
    ])
  })
})
