/*
 * modelKey drops a final bracketed suffix in linear time: the earlier bracket pattern took about 1 s for 32,000 opening brackets.
 */
import { describe, expect, it } from 'vitest'
import { modelKey } from '../src/shared/cost.js'

describe('modelKey and a final bracketed suffix', () => {
  it('drops the same suffix as before', () => {
    for (const name of [
      '',
      ']',
      '[]',
      'Model[1m]',
      'model-20260101[beta]',
      'a]b[c]',
      '[a][b',
      'a[[b]',
      'model-20260101',
      'a]'
    ]) {
      const expected = name
        .trim()
        .toLowerCase()
        .replace(/\[[^\]]*\]$/, '')
        .replace(/-\d{8}$/, '')
      expect(modelKey(name)).toBe(expected)
    }
  })

  it('reads many opening brackets in well under a second', () => {
    const started = Date.now()
    const name = '['.repeat(200_000)
    expect(modelKey(name)).toBe(name)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
