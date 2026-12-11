/*
 * Tests the "Open in Skribly Agent" link: a task link of either scheme gives the uppercased key, anything else (another
 * scheme or host, extra segments, credentials, a port, a query, a fragment, a bad or over-long key) gives nothing, the
 * link is found among command line arguments, and a key of a local task resolves to its project.
 */
import { describe, expect, it } from 'vitest'
import { DEEP_LINK_MAX, linkFromArgv, parseDeepLink, resolveDeepLink } from '../src/shared/deep-link'

describe('parseDeepLink', () => {
  it('reads the key of a task link of either scheme', () => {
    expect(parseDeepLink('skribly://task/DOCS-12')).toEqual({ kind: 'task', key: 'DOCS-12' })
    expect(parseDeepLink('skryba://task/abc_1-7')).toEqual({ kind: 'task', key: 'ABC_1-7' })
    expect(parseDeepLink('skribly://task/DOCS-12/')).toEqual({ kind: 'task', key: 'DOCS-12' })
  })

  it('refuses everything else', () => {
    for (const bad of [
      'https://task/DOCS-12',
      'skribly://run/DOCS-12',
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
    ])
      expect({ bad, parsed: parseDeepLink(bad) }).toEqual({ bad, parsed: undefined })
  })
})

describe('linkFromArgv', () => {
  it('finds the link among the arguments', () => {
    expect(linkFromArgv(['/opt/skribly', '--flag', 'skribly://task/A-1'])).toBe('skribly://task/A-1')
    expect(linkFromArgv(['/opt/skribly', '--flag'])).toBeUndefined()
  })
})

describe('resolveDeepLink', () => {
  it('adds the project of a local task with the key', () => {
    const tasks = [{ key: 'docs-12', projectId: 'p1' }]
    expect(resolveDeepLink('skribly://task/DOCS-12', tasks)).toEqual({ key: 'DOCS-12', projectId: 'p1' })
    expect(resolveDeepLink('skribly://task/DOCS-13', tasks)).toEqual({ key: 'DOCS-13' })
    expect(resolveDeepLink('skribly://evil', tasks)).toBeUndefined()
  })
})
