/*
 * Tests of the plugin permission checks (src/shared/plugin-permissions.ts): declared paths cover themselves and what
 * is below them, read only unless declared for writing, and never a path that leaves the plugin; hosts match exactly
 * or through a subdomain wildcard that never covers the bare domain, only over https without a port or a user; and a
 * program is allowed only by its exact name. Nothing undeclared passes, and each refusal has a reason.
 */
import { describe, expect, it } from 'vitest'
import type { PluginPermission } from '../src/shared/plugin-api'
import { hostOf, mayReachHost, mayRunProgram, mayUseFile } from '../src/shared/plugin-permissions'

const permissions: PluginPermission[] = [
  { kind: 'files', paths: ['data', 'notes.md'], write: false },
  { kind: 'files', paths: ['cache'], write: true },
  { kind: 'network', hosts: ['api.github.com', '*.skribly.pl'] },
  { kind: 'commands', programs: ['git', 'node'] }
]

describe('plugin permissions', () => {
  it('allows declared files and folders below them, and writing only where declared', () => {
    expect(mayUseFile(permissions, 'data/sprint.json', false)).toEqual({ ok: true })
    expect(mayUseFile(permissions, 'notes.md', false)).toEqual({ ok: true })
    expect(mayUseFile(permissions, 'cache/a/b.json', true)).toEqual({ ok: true })
    expect(mayUseFile(permissions, 'data/sprint.json', true)).toEqual({
      ok: false,
      reason: 'the path data/sprint.json is declared for reading only'
    })
    expect(mayUseFile(permissions, 'database.json', false)).toEqual({
      ok: false,
      reason: 'the path database.json is not declared'
    })
    expect(mayUseFile(permissions, 'notes.md.bak', false).ok).toBe(false)
  })

  it('refuses paths that leave the plugin', () => {
    for (const file of ['../secrets', 'data/../../x', '/etc/passwd', 'C:/x', 'data\\x', ''])
      expect(mayUseFile(permissions, file, false).ok).toBe(false)
  })

  it('allows declared hosts over https only, a wildcard covering subdomains but not the bare domain', () => {
    expect(mayReachHost(permissions, 'https://api.github.com/repos')).toEqual({ ok: true })
    expect(mayReachHost(permissions, 'https://docs.skribly.pl/agent')).toEqual({ ok: true })
    expect(mayReachHost(permissions, 'https://a.b.skribly.pl/')).toEqual({ ok: true })
    expect(mayReachHost(permissions, 'https://skribly.pl/')).toEqual({
      ok: false,
      reason: 'the host skribly.pl is not declared'
    })
    expect(mayReachHost(permissions, 'https://evilskribly.pl/').ok).toBe(false)
    expect(mayReachHost(permissions, 'https://github.com/').ok).toBe(false)
    for (const url of [
      'http://api.github.com/',
      'https://api.github.com:8443/',
      'https://user:pass@api.github.com/',
      'https://127.0.0.1/',
      'file:///etc/passwd',
      'not a url'
    ])
      expect(mayReachHost(permissions, url)).toEqual({
        ok: false,
        reason: 'only https addresses with a plain host name and no port are allowed'
      })
    expect(hostOf('https://API.GitHub.com/x')).toBe('api.github.com')
  })

  it('allows a program only by its exact declared name', () => {
    expect(mayRunProgram(permissions, 'git')).toEqual({ ok: true })
    expect(mayRunProgram(permissions, 'npm')).toEqual({ ok: false, reason: 'the program npm is not declared' })
    for (const program of ['/usr/bin/git', 'git status', 'git;rm', ''])
      expect(mayRunProgram(permissions, program).ok).toBe(false)
  })

  it('refuses everything when nothing is declared', () => {
    expect(mayUseFile([], 'data/a', false).ok).toBe(false)
    expect(mayReachHost([], 'https://api.github.com/').ok).toBe(false)
    expect(mayRunProgram([], 'git').ok).toBe(false)
  })
})
