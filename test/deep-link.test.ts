/*
 * Tests the "Open in Skribly Agent" link: W3-A-T17 `skribly://open?tracker=<host>&issue=<KEY>` (with optional
 * `&session=<id>`), legacy `skribly://task/<KEY>` and `skryba://` forms, configured tracker host enforcement,
 * rejection of unknown hosts, bad keys, paths in keys, javascript: values, extra params, credentials, and over-long
 * links, plus command line argv extraction.
 */
import { describe, expect, it } from 'vitest'
import {
  DEEP_LINK_MAX,
  extractConfiguredTrackerHosts,
  linkFromArgv,
  parseDeepLink,
  resolveDeepLink
} from '../src/shared/deep-link'

describe('parseDeepLink', () => {
  it('parses skribly://open with tracker, issue, and optional session', () => {
    expect(parseDeepLink('skribly://open?tracker=tracker.skribly.pl&issue=DOCS-12')).toEqual({
      kind: 'open',
      key: 'DOCS-12',
      trackerHost: 'tracker.skribly.pl'
    })
    expect(parseDeepLink('skribly://open?tracker=localhost:8100&issue=abc_1-7&session=sess_01')).toEqual({
      kind: 'open',
      key: 'ABC_1-7',
      trackerHost: 'localhost:8100',
      sessionId: 'sess_01'
    })
  })

  it('keeps legacy skribly://task/<KEY> and skryba://task/<KEY> compatibility', () => {
    expect(parseDeepLink('skribly://task/DOCS-12')).toEqual({ kind: 'task', key: 'DOCS-12' })
    expect(parseDeepLink('skryba://task/abc_1-7')).toEqual({ kind: 'task', key: 'ABC_1-7' })
    expect(parseDeepLink('skribly://task/DOCS-12/')).toEqual({ kind: 'task', key: 'DOCS-12' })
  })

  it('refuses bad keys, paths in keys, javascript: values, unknown params, and other malformed links', () => {
    for (const bad of [
      'https://open?tracker=tracker.skribly.pl&issue=DOCS-12',
      'skribly://run/DOCS-12',
      'skribly://open?tracker=tracker.skribly.pl&issue=DOCS-12&prompt=rm',
      'skribly://open?tracker=tracker.skribly.pl&issue=../../etc/passwd',
      'skribly://open?tracker=javascript:alert(1)&issue=DOCS-12',
      'skribly://open?tracker=tracker.skribly.pl&issue=javascript:alert(1)',
      'skribly://open?tracker=tracker.skribly.pl&issue=DOCS-12&session=javascript:alert(1)',
      'skribly://open/extra?tracker=tracker.skribly.pl&issue=DOCS-12',
      'skribly://task/DOCS-12/start',
      'skribly://user:pw@task/DOCS-12',
      'skribly://task:8080/DOCS-12',
      'skribly://task/DOCS-12?prompt=rm',
      'skribly://task/DOCS-12#x',
      'skribly://task/..%2F..%2Fetc',
      'skribly://task/12-DOCS',
      'skribly://task/DOCS-',
      `skribly://task/${'A'.repeat(DEEP_LINK_MAX)}-1`,
      'not a url'
    ]) {
      expect({ bad, parsed: parseDeepLink(bad) }).toEqual({ bad, parsed: undefined })
    }
  })
})

describe('linkFromArgv', () => {
  it('finds the link among the arguments', () => {
    expect(linkFromArgv(['/opt/skribly', '--flag', 'skribly://open?tracker=tracker.skribly.pl&issue=A-1'])).toBe(
      'skribly://open?tracker=tracker.skribly.pl&issue=A-1'
    )
    expect(linkFromArgv(['/opt/skribly', '--flag', 'skribly://task/A-1'])).toBe('skribly://task/A-1')
    expect(linkFromArgv(['/opt/skribly', '--flag'])).toBeUndefined()
  })
})

describe('resolveDeepLink', () => {
  it('enforces configured tracker host for open links and resolves local project', () => {
    const tasks = [{ key: 'docs-12', projectId: 'p1' }]
    const hosts = extractConfiguredTrackerHosts([
      { url: 'https://tracker.skribly.pl' },
      { url: 'http://localhost:8100' }
    ])

    expect(
      resolveDeepLink('skribly://open?tracker=tracker.skribly.pl&issue=DOCS-12&session=sess_1', tasks, hosts)
    ).toEqual({
      key: 'DOCS-12',
      projectId: 'p1',
      trackerHost: 'tracker.skribly.pl',
      sessionId: 'sess_1'
    })

    expect(resolveDeepLink('skribly://open?tracker=evil.example&issue=DOCS-12', tasks, hosts)).toBeUndefined()
    expect(resolveDeepLink('skribly://open?tracker=tracker.skribly.pl&issue=DOCS-12', tasks)).toBeUndefined()
    expect(resolveDeepLink('skribly://task/DOCS-12', tasks, hosts)).toEqual({ key: 'DOCS-12', projectId: 'p1' })
    expect(resolveDeepLink('skribly://task/DOCS-13', tasks, hosts)).toEqual({ key: 'DOCS-13' })
    expect(resolveDeepLink('skribly://evil', tasks, hosts)).toBeUndefined()
  })
})
