/*
 * Server configuration removes comments after values in linear time.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseCodexEntry } from '../src/main/services/mcp-health'

const source = readFileSync(new URL('../src/main/services/mcp-health.ts', import.meta.url), 'utf8')
const start = source.indexOf('const CONFIG_LINE_END')
const end = source.indexOf('export function parseCodexEntry(', start)
if (start < 0 || end < 0) throw new Error('Could not read the configuration comment reader')
const code = source.slice(start, end).replace('(value: string): string =>', '(value) =>')
const withoutConfigComment = new Function(`${code}\nreturn withoutConfigComment`)() as (value: string) => string

describe('comments in server configuration values', () => {
  it('removes the same comments as the earlier pattern', () => {
    const parts = ['a', '#', ' ', '\t', '\n', '\r', '\u2028', '\u2029', '\u00a0']
    let seed = 130
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      expect(withoutConfigComment(text)).toBe(text.replace(/\s+#.*$/, ''))
    }
    expect(parseCodexEntry('[mcp_servers.one]\ncommand = run # comment\n', 'one')?.command).toBe('run')
  })

  it('reads a long configuration value with many spaces in one pass', () => {
    const value = `run${' '.repeat(100_000)}end`
    const started = Date.now()
    expect(parseCodexEntry(`[mcp_servers.one]\ncommand = ${value} # comment\n`, 'one')?.command === value).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
