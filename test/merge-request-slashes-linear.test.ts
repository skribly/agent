/*
 * Merge request and repository addresses remove outer slashes in one pass.
 */
import { describe, expect, it } from 'vitest'
import { parseRemote, repositoryUrl } from '../src/shared/merge-request'

describe('slashes in merge request remotes', () => {
  it('reads the same repository paths as the earlier patterns', () => {
    const values = ['']
    let level = ['']
    for (let count = 0; count < 4; count += 1) {
      level = level.flatMap((text) => ['/', 'a', '.git'].map((part) => text + part))
      values.push(...level)
    }
    for (const value of new Set(values)) {
      const path = `team/app${value}`
      const remote = `https://example.test/${path}`
      const parsed = path.replace(/\.git$/, '').replace(/^\/+|\/+$/g, '')
      expect(parseRemote(remote)).toEqual(
        /^[\w.-]+(\/[\w.-]+)+$/.test(parsed) ? { host: 'example.test', path: parsed } : undefined
      )
      const url = new URL(remote)
      const bare = url.pathname
        .replace(/\/+$/, '')
        .replace(/\.git$/, '')
        .replace(/\/+$/, '')
      expect(repositoryUrl(remote)).toBe(bare ? `https://example.test${bare}` : undefined)
      const scpBare = path
        .replace(/\/+$/, '')
        .replace(/\.git$/, '')
        .replace(/\/+$/, '')
      expect(repositoryUrl(`git@example.test:${path}`)).toBe(`https://example.test/${scpBare}`)
    }
  })

  it('reads a long remote with many slashes in one pass', () => {
    const path = `team${'/'.repeat(5000)}app`
    const started = Date.now()
    expect(repositoryUrl(`https://example.test/${path}///`) === `https://example.test/${path}`).toBe(true)
    expect(parseRemote(`https://example.test/${'a'.repeat(10)}/${'b'.repeat(10)}///`)).toEqual({
      host: 'example.test',
      path: `${'a'.repeat(10)}/${'b'.repeat(10)}`
    })
    const long = `team${'/'.repeat(100_000)}app`
    expect(repositoryUrl(`git@example.test:${long}.git///`) === `https://example.test/${long}`).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
