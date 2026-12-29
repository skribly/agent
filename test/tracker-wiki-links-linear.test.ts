/*
 * The conversion to tracker wiki text reads Markdown links in one pass.
 */
import { describe, expect, it } from 'vitest'
import { markdownToJiraWiki } from '../src/main/services/trackers/format'

describe('links converted to tracker wiki text', () => {
  it('converts the same links as the earlier pattern and keeps their labels', () => {
    const parts = ['[', '[a]', '[b', ']', '(', ')', '(https://x)', '(http://', 'https://y', ' ', 'z', '$&']
    let seed = 166
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 3000; count += 1) {
      let text = ''
      const length = random(10)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)] ?? ''
      const expected = markdownToJiraWiki(text.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '[$1|$2]'))
      expect([markdownToJiraWiki(text), JSON.stringify(text)]).toEqual([expected, JSON.stringify(text)])
    }
    expect(markdownToJiraWiki('See [docs](https://example.com/a).')).toContain('[docs|https://example.com/a]')
  })

  it('reads text with many unfinished links quickly', () => {
    const started = Date.now()
    const text = '[a'.repeat(50000)
    expect(markdownToJiraWiki(text)).toBe(text)
    const other = '[a](https://'.repeat(50000)
    expect(markdownToJiraWiki(other)).toBe(other)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
