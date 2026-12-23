/*
 * Tests of src/shared/update-feed.ts: the feed each system and channel resolves to, all in the public
 * repository skribly/agent; the version order with prereleases; the newest tag of a releases Atom feed; and the one
 * version line, package.json at 1.1.0 or later, above the last release of the old feed (1.0.37).
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  compareVersions,
  newer,
  newestTag,
  normalizeChannel,
  PUBLIC_FEED,
  resolveFeed
} from '../src/shared/update-feed'

const ROOT = path.resolve(import.meta.dirname, '..')

describe('resolveFeed', () => {
  it.each([
    ['win32', 'stable', false],
    ['win32', 'beta', true],
    ['linux', 'stable', false],
    ['linux', 'beta', true]
  ] as const)('%s, %s: electron-updater on skribly/agent', (platform, channel, allowPrerelease) => {
    expect(resolveFeed(platform, channel)).toEqual({
      system: 'feed',
      channel,
      options: { provider: 'github', owner: 'skribly', repo: 'agent', releaseType: 'release' },
      allowPrerelease
    })
  })

  it('darwin, stable: latest-mac.yml of the latest full release', () => {
    expect(resolveFeed('darwin', 'stable')).toEqual({
      system: 'mac',
      channel: 'stable',
      latestMac: 'https://github.com/skribly/agent/releases/latest/download/latest-mac.yml'
    })
  })

  it('darwin, beta: the releases Atom feed, prereleases included', () => {
    expect(resolveFeed('darwin', 'beta')).toEqual({
      system: 'mac',
      channel: 'beta',
      releasesAtom: 'https://github.com/skribly/agent/releases.atom'
    })
  })

  it('takes stable for anything that is not beta', () => {
    expect(normalizeChannel('beta')).toBe('beta')
    for (const v of [undefined, '', 'nightly', 1]) expect(normalizeChannel(v)).toBe('stable')
    expect(PUBLIC_FEED.repo).toBe('agent')
  })
})

describe('versions', () => {
  it('orders releases and prereleases as semver does', () => {
    const order = ['1.0.9', '1.0.10', '1.0.37', '1.1.0-beta.0', '1.1.0-beta.2', '1.1.0-beta.10', '1.1.0', '1.2.0']
    for (let i = 1; i < order.length; i++) {
      expect(newer(order[i], order[i - 1])).toBe(true)
      expect(newer(order[i - 1], order[i])).toBe(false)
    }
    expect(compareVersions('v1.1.0', '1.1.0')).toBe(0)
    expect(newer('0.1.0', '1.0.7')).toBe(false)
  })

  it('picks the highest version tag of an Atom feed', () => {
    const atom = ['v1.1.0', 'v1.2.0-beta.1', 'not-a-version', 'v1.1.1']
      .map((t) => `<link rel="alternate" href="https://github.com/skribly/agent/releases/tag/${t}"/>`)
      .join('\n')
    expect(newestTag(atom)).toBe('v1.2.0-beta.1')
    expect(newestTag('<feed></feed>')).toBeUndefined()
  })

  it('skips a tag with a broken percent escape instead of throwing', () => {
    const atom = ['v1.2.0', 'v1.3.0%E0%A4%A', 'v1.1.0']
      .map((t) => `<link rel="alternate" href="https://github.com/skribly/agent/releases/tag/${t}"/>`)
      .join('\n')
    expect(newestTag(atom)).toBe('v1.2.0')
  })

  it('keeps one version line in package.json, above the last release of the old feed', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string }
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8')) as { version: string }
    expect(newer(pkg.version, '1.0.37')).toBe(true)
    expect(compareVersions(pkg.version.replace(/-.*/, ''), '1.1.0')).toBeGreaterThanOrEqual(0)
    expect(lock.version).toBe(pkg.version)
  })
})
