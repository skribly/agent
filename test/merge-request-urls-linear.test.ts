/*
 * Pull request and merge request addresses are found by reading each word a fixed number of times.
 */
import { describe, expect, it } from 'vitest'
import { mrUrl } from '../src/shared/merge-request'

const earlier = (text: string, forge?: 'github' | 'gitlab'): string | undefined => {
  const github = /https:\/\/\S+\/pull\/\d+/.exec(text)?.[0]
  const gitlab = /https:\/\/\S+\/-\/merge_requests\/\d+/.exec(text)?.[0]
  if (forge === 'github') return github
  if (forge === 'gitlab') return gitlab
  return gitlab || github
}

describe('finding pull request and merge request addresses', () => {
  it('finds the same addresses as the earlier patterns', () => {
    const parts = ['https://', 'http://', '/', 'a', ' ', '\n', '\u00a0', '/pull/', '/-/merge_requests/', '1', '23', 'x']
    let seed = 134
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(10)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      expect(mrUrl(text)).toBe(earlier(text))
      expect(mrUrl(text, 'github')).toBe(earlier(text, 'github'))
      expect(mrUrl(text, 'gitlab')).toBe(earlier(text, 'gitlab'))
    }
    expect(mrUrl('see https://github.com/owner/repo/pull/12.')).toBe('https://github.com/owner/repo/pull/12')
  })

  it('reads a long word with many address beginnings in linear time', () => {
    const prefix = 'https://'.repeat(100_000)
    const started = Date.now()
    expect(mrUrl(prefix)).toBeUndefined()
    expect(mrUrl(`${prefix}/pull/7`) === `${prefix}/pull/7`).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
