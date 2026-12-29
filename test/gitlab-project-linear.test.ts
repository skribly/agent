/*
 * The GitLab tracker reads the project from an issue address in one pass.
 */
import { describe, expect, it } from 'vitest'
import { gitlabProject } from '../src/main/services/trackers/gitlab'

describe('GitLab projects in issue addresses', () => {
  it('returns the same project as the earlier pattern', () => {
    const old = /\/(.+)\/-\/(?:issues|work_items)\//
    const parts = ['/', '-', '/-/issues/', '/-/work_items/', 'group', 'x', '\n', '\r', '\u2028']
    let seed = 172
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 5000; count += 1) {
      let path = ''
      const length = random(10)
      for (let index = 0; index < length; index += 1) path += parts[random(parts.length)] ?? ''
      expect([gitlabProject(path), JSON.stringify(path)]).toEqual([old.exec(path)?.[1], JSON.stringify(path)])
    }
  })

  it('reads a long address without an issue quickly', () => {
    const started = Date.now()
    expect(gitlabProject('/a'.repeat(100000))).toBeUndefined()
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
