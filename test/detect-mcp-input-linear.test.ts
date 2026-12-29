/*
 * The terminal detector reads MCP input requests in one pass and keeps the earlier matches.
 */
import { describe, expect, it } from 'vitest'
import { classify } from '../src/main/services/detect'

const detected = (text: string): boolean =>
  classify({ lines: [text], title: '' }, 'claude')?.rule === 'claude.mcp-input'

describe('MCP input requests on the terminal', () => {
  it('detects the same requests as the earlier pattern', () => {
    const old = /MCP server .* requests your input/i
    const parts = [
      'MCP server ',
      'mcp server ',
      ' requests your input',
      ' REQUESTS YOUR INPUT',
      ' ',
      'x',
      '\n',
      '\r',
      '\u2028',
      '\u2029',
      'İ',
      'ſ'
    ]
    let seed = 155
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 3000; count += 1) {
      let text = ''
      const length = random(9)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)] ?? ''
      expect([detected(text), JSON.stringify(text)]).toEqual([old.test(text), JSON.stringify(text)])
    }
  })

  it('reads a long line of repeated MCP server prefixes quickly', () => {
    const start = performance.now()
    expect(detected('MCP server '.repeat(100000))).toBe(false)
    expect(detected(`${'MCP server '.repeat(100000)} requests your input`)).toBe(true)
    expect(performance.now() - start).toBeLessThan(1000)
  })
})
