/*
 * Tracker repository keys are split by finding their separators in linear time.
 */
import { describe, expect, it } from 'vitest'
import { splitRepoKey } from '../src/main/services/trackers/format'

const earlier = (key: string): { repo: string; number: string } | undefined => {
  const m = /^([^\s#]+\/[^\s#]+)#(\d+)$/.exec(key.trim())
  return m ? { repo: m[1], number: m[2] } : undefined
}

describe('splitting tracker repository keys', () => {
  it('reads the same keys as the earlier pattern', () => {
    const values = ['']
    let level = ['']
    for (let count = 0; count < 5; count += 1) {
      level = level.flatMap((text) => ['/', 'a', ' ', '#', '1'].map((part) => text + part))
      values.push(...level)
    }
    for (const value of values) {
      for (const key of [value, `${value}#12`, ` ${value}/repo#3 `, `${value}/#3`]) {
        expect(splitRepoKey(key)).toEqual(earlier(key))
      }
    }
    expect(splitRepoKey('owner/repo#12')).toEqual({ repo: 'owner/repo', number: '12' })
  })

  it('reads a long key with many slashes in linear time', () => {
    const key = `${'/'.repeat(100_000)}repo`
    const started = Date.now()
    expect(splitRepoKey(key)).toBeUndefined()
    expect(splitRepoKey(`${key}#4`)?.number).toBe('4')
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
