/*
 * cleanTitle drops <think> blocks in one pass: `/<think>[\s\S]*?<\/think>/g` took about 2 s for 32,000 unclosed
 * `<think>` openers.
 */
import { describe, expect, it } from 'vitest'
import { cleanTitle } from '../src/shared/short-text.js'

describe('cleanTitle and think blocks in one pass', () => {
  it('drops think blocks as before', () => {
    expect(cleanTitle('<think>reasoning</think>\nRelease notes')).toBe('Release notes')
    expect(cleanTitle('<think>open\nTitle')).toBe('<think>open')
    expect(cleanTitle('<think>a</think><think>b</think>Title')).toBe('Title')
  })

  it('reads 200 KB of unclosed openers in well under a second', () => {
    const started = Date.now()
    cleanTitle('<think>'.repeat(25_000))
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
