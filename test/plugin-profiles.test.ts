/*
 * Tests of extension profiles (src/shared/plugin-profiles.ts): a profile keeps each plugin with its prompt and
 * nothing that enables it, every problem of a bad profile or bundle is listed at once, a prompt that looks like a
 * secret is refused, a bundle round trip keeps the profiles, an import keeps a profile with the same id unless asked
 * to replace it, and the rebuild plan names the missing plugins and those built for another API version.
 */
import { describe, expect, it } from 'vitest'
import {
  buildProfileBundle,
  checkProfile,
  mergeProfiles,
  parseProfileBundle,
  rebuildPlan,
  type ExtensionProfile
} from '../src/shared/plugin-profiles'

const FAKE_TOKEN = ['ghp', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('_')

const profile = (over: Partial<ExtensionProfile> = {}): ExtensionProfile => ({
  id: 'client-a',
  name: 'Client A',
  scope: 'team',
  plugins: [
    { name: 'sprint-panel', prompt: 'Show the current sprint next to the tasks.', version: '0.1.0' },
    { name: 'time-log', prompt: 'Log the time of each task to the tracker.' }
  ],
  updatedAt: '2026-11-26T22:00:00.000Z',
  ...over
})

describe('checkProfile', () => {
  it('accepts a profile and keeps only the known fields', () => {
    const result = checkProfile({ ...profile(), enabled: true, granted: [{ kind: 'network', hosts: ['a.pl'] }] })
    expect(result).toEqual({ ok: true, profile: profile() })
  })

  it('lists every problem at once', () => {
    const result = checkProfile({
      id: 'Bad Id',
      name: '',
      scope: 'everyone',
      updatedAt: 'yesterday',
      plugins: [{ name: 'X', prompt: 'a' }, { name: 'ok-name', prompt: '' }, 'x']
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.problems).toHaveLength(7)
    expect(result.problems.join('\n')).toMatch(/scope must be project or team/)
  })

  it('refuses a plugin listed twice and a prompt with a secret', () => {
    const result = checkProfile(
      profile({
        plugins: [
          { name: 'sprint-panel', prompt: 'One' },
          { name: 'sprint-panel', prompt: 'Two' },
          { name: 'leaky', prompt: `Use the token ${FAKE_TOKEN} for the API.` }
        ]
      })
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.problems).toEqual([
      'profile.plugins[1].name "sprint-panel" is listed twice',
      'profile.plugins[2].prompt looks like it holds a secret'
    ])
  })
})

describe('profile bundle', () => {
  it('keeps the profiles through a round trip', () => {
    const bundle = buildProfileBundle([profile(), profile({ id: 'solo', scope: 'project' })], new Date(0))
    expect(parseProfileBundle(JSON.stringify(bundle))).toEqual({
      ok: true,
      profiles: [profile(), profile({ id: 'solo', scope: 'project' })]
    })
  })

  it('refuses another format, version or a repeated id', () => {
    expect(parseProfileBundle('{')).toEqual({ ok: false, problems: ['the file is not JSON'] })
    expect(parseProfileBundle(JSON.stringify({ format: 'skribly-additions', version: 1, profiles: [] })).ok).toBe(false)
    const future = { ...buildProfileBundle([], new Date(0)), version: 2 }
    expect(parseProfileBundle(JSON.stringify(future))).toEqual({
      ok: false,
      problems: ['version 2 of the file is not supported']
    })
    const twice = buildProfileBundle([profile(), profile()], new Date(0))
    expect(parseProfileBundle(JSON.stringify(twice))).toEqual({
      ok: false,
      problems: ['profiles[1].id "client-a" is used twice']
    })
  })
})

describe('mergeProfiles', () => {
  const mine = profile({ name: 'Mine' })
  const theirs = profile({ name: 'Theirs' })
  const other = profile({ id: 'other' })

  it('keeps a profile with the same id unless asked to replace it', () => {
    const kept = mergeProfiles([mine], [theirs, other], false)
    expect(kept).toMatchObject({ added: ['other'], replaced: [], kept: ['client-a'] })
    expect(kept.profiles.map((p) => p.name)).toEqual(['Mine', 'Client A'])
    const replaced = mergeProfiles([mine], [theirs], true)
    expect(replaced).toMatchObject({ added: [], replaced: ['client-a'], kept: [] })
    expect(replaced.profiles[0].name).toBe('Theirs')
  })
})

describe('rebuildPlan', () => {
  it('names the missing plugins and those built for another API version', () => {
    const plan = rebuildPlan(profile(), [{ name: 'sprint-panel', version: '0.1.0', apiVersion: '^0.9' }])
    expect(plan).toEqual([
      { name: 'sprint-panel', prompt: 'Show the current sprint next to the tasks.', reason: 'api' },
      { name: 'time-log', prompt: 'Log the time of each task to the tracker.', reason: 'missing' }
    ])
    const ready = rebuildPlan(profile(), [
      { name: 'sprint-panel', version: '0.1.0', apiVersion: '^1.0' },
      { name: 'time-log', version: '1.0.0', apiVersion: '^1.0' }
    ])
    expect(ready).toEqual([])
  })
})
