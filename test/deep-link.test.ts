/*
 * Unit tests for W3-A-T17 deep-link validation (src/main/deep-link.ts):
 * verifies valid routing for configured trackers and refusal of unknown
 * hosts, malformed keys, path traversal, and javascript: schemes.
 */

import { describe, expect, it } from 'vitest'
import { extractDeepLinkFromArgv, parseDeepLink } from '../src/main/deep-link'

const CONFIGURED = ['https://tracker.skribly.pl', 'https://jira.example.org/api']

describe('parseDeepLink (W3-A-T17)', () => {
  it('routes a valid skribly://open link with configured tracker and issue key', () => {
    const res = parseDeepLink('skribly://open?tracker=tracker.skribly.pl&issue=BOARD-42', CONFIGURED)
    expect(res).toEqual({
      ok: true,
      target: { trackerHost: 'tracker.skribly.pl', issueKey: 'BOARD-42' }
    })
  })

  it('accepts an optional validated session id', () => {
    const res = parseDeepLink(
      'skribly://open?tracker=tracker.skribly.pl&issue=BOARD-42&session=sess_abc-123',
      CONFIGURED
    )
    expect(res).toEqual({
      ok: true,
      target: { trackerHost: 'tracker.skribly.pl', issueKey: 'BOARD-42', sessionId: 'sess_abc-123' }
    })
  })

  it('refuses unknown hosts, bad keys, path traversal, and javascript: values', () => {
    expect(parseDeepLink('skribly://open?tracker=evil.example&issue=BOARD-42', CONFIGURED)).toEqual({
      ok: false,
      reason: 'unknown_tracker'
    })
    expect(parseDeepLink('skribly://open?tracker=tracker.skribly.pl&issue=../../etc/passwd', CONFIGURED)).toEqual({
      ok: false,
      reason: 'invalid_issue_key'
    })
    expect(parseDeepLink('skribly://open?tracker=tracker.skribly.pl&issue=javascript:alert(1)', CONFIGURED)).toEqual({
      ok: false,
      reason: 'invalid_issue_key'
    })
    expect(parseDeepLink('javascript:alert(1)', CONFIGURED)).toEqual({
      ok: false,
      reason: 'invalid_scheme'
    })
    expect(
      parseDeepLink('skribly://open?tracker=tracker.skribly.pl&issue=BOARD-42&session=../bad', CONFIGURED)
    ).toEqual({
      ok: false,
      reason: 'invalid_session_id'
    })
  })

  it('extracts skribly:// URL from Windows/Linux second-instance argv', () => {
    expect(
      extractDeepLinkFromArgv(['electron', '--flag', 'skribly://open?tracker=tracker.skribly.pl&issue=BOARD-7'])
    ).toBe('skribly://open?tracker=tracker.skribly.pl&issue=BOARD-7')
    expect(extractDeepLinkFromArgv(['electron', '--flag'])).toBeNull()
  })
})
