/*
 * Verifies Skribly Agent to Skribly Tracker sync payloads, approval escalation
 * records, and round-trip `skribly-agent://open` deep link parsing.
 */

import { describe, expect, it } from 'vitest'
import {
  buildTrackerApprovalEscalation,
  buildTrackerDeepLink,
  buildTrackerSessionSyncPayload,
  parseTrackerDeepLink
} from '../src/shared/tracker-sync-bridge'

describe('tracker-sync-bridge', () => {
  it('builds a Tracker sync payload with graph links and deduplicated file counts', () => {
    const payload = buildTrackerSessionSyncPayload({
      sessionId: 'sess-7',
      issueKey: 'TRK-88',
      agent: 'claude',
      model: 'claude-sonnet-4',
      status: 'running',
      branch: 'feat/ops-errors',
      commitSha: '5f46cde',
      pullRequestUrl: 'https://github.com/skribly/tracker/pull/272',
      inputTokens: 1200,
      outputTokens: 450,
      costUsd: 0.0185,
      modifiedFiles: ['src/a.ts', 'src/a.ts', 'src/b.ts'],
      updatedAt: '2026-12-31T09:50:00Z'
    })

    expect(payload.tokens.total).toBe(1650)
    expect(payload.filesChangedCount).toBe(2)
    expect(payload.graphLinks).toEqual([
      { kind: 'branch', ref: 'feat/ops-errors' },
      { kind: 'commit', ref: '5f46cde' },
      { kind: 'pull_request', ref: 'https://github.com/skribly/tracker/pull/272' }
    ])
  })

  it('builds approval escalation payloads and round-trips skribly-agent deep links', () => {
    const esc = buildTrackerApprovalEscalation({
      issueKey: 'TRK-88',
      sessionId: 'sess-7',
      tool: 'git.push',
      summary: 'Push feat/ops-errors to origin'
    })
    expect(esc.tab).toBe('/approvals')
    expect(esc.inboxFlag).toBe('agent_waiting')

    const url = buildTrackerDeepLink({
      issueKey: 'TRK-88',
      project: 'tracker',
      branch: 'feat/ops-errors',
      action: 'resume'
    })
    expect(parseTrackerDeepLink(url)).toEqual({
      issueKey: 'TRK-88',
      project: 'tracker',
      branch: 'feat/ops-errors',
      action: 'resume'
    })
    expect(parseTrackerDeepLink('https://example.com')).toBeUndefined()
  })
})
