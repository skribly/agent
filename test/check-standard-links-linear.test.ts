/*
 * check-standard reads the links of Markdown files in one pass and reports the same broken links
 * as the earlier pattern, also for files with many unclosed brackets.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../.tools/check-standard.mjs', import.meta.url), 'utf8')

const check = new Function(
  'files',
  `const markdownFiles = (_dir, found) => found.push('README.md')
const stripCode = (text) => text
const read = () => files
const dirname = () => ''
const resolve = (_dir, path) => path
const existsSync = (path) => path === 'present.md'
const relative = (_dir, file) => file
${source.slice(source.indexOf('// Reads the links of a Markdown file in one pass'), source.indexOf('const FLAGS ='))}
return checkLinks`
) as (text: string) => (dir: string, problems: string[]) => void

const broken = (text: string) => {
  const problems: string[] = []
  check(text)('', problems)
  return problems.map((problem: string) => problem.replace('broken link in README.md: ', ''))
}

const earlier = (text: string) =>
  [...text.matchAll(/\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)]
    .map((match) => match[1])
    .filter((target) => target !== 'present.md')

describe('Markdown links in the standard check', () => {
  it('reports missing targets and keeps titles, angle brackets and other prefixes', () => {
    expect(
      broken('[a](present.md) [b](missing.md) [c](<space.md> "Title") [d](https://example.com) [e](#top)')
    ).toEqual(['missing.md', 'space.md'])
  })

  it('reads the same links as the earlier pattern', () => {
    let seed = 11
    const random = (count: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    const parts = ['[a](', '[', ']', '(', ')', '<', '>', ' "', '"', ' ', 'a', '\n', '](b)', 'present.md']
    for (let count = 0; count < 3000; count += 1) {
      let text = ''
      const length = random(18)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)] ?? ''
      expect(broken(text)).toEqual(earlier(text))
    }
  })

  it('reads long files with unclosed links in one pass', () => {
    const started = Date.now()
    for (const part of ['[a](', '[a](b "', '[']) {
      expect(broken(part.repeat(30_000))).toEqual([])
    }
    expect(Date.now() - started).toBeLessThan(3000)
  })
})
