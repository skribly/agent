/*
 * Diagrams remove comment lines in one pass through their source.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../src/renderer/src/components/MermaidBlock.tsx', import.meta.url), 'utf8')
const start = source.indexOf('const COMMENT_LINE_END')
const end = source.indexOf('const PAUSE_MS', start)
if (start < 0 || end < 0) throw new Error('Could not read the diagram comment reader')
const code = source
  .slice(start, end)
  .replace('(code: string): string', '(code)')
  .replace('const parts: string[] = []', 'const parts = []')
const withoutDiagramComments = new Function(`${code}\nreturn withoutDiagramComments`)() as (text: string) => string

const earlier = (text: string): string => text.replace(/^\s*%%.*$/gm, '')

describe('comment lines in diagrams', () => {
  it('removes the same comments as the earlier pattern', () => {
    const parts = ['a', '%', '%%', ' ', '\t', '\n', '\r', '\u2028', '\u2029', '\u00a0']
    let seed = 129
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      expect(withoutDiagramComments(text)).toBe(earlier(text))
    }
    expect(withoutDiagramComments('%% comment\ngraph TD')).toBe('\ngraph TD')
    expect(source).toContain('withoutDiagramComments(source.replace(')
  })

  it('reads a long diagram with many blank lines in one pass', () => {
    const blanks = '\n'.repeat(100_000)
    const started = Date.now()
    expect(withoutDiagramComments(`${blanks}graph TD`) === `${blanks}graph TD`).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
