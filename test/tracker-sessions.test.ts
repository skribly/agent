/*
 * Unit tests for W3-A-T18 tracker session sync against a fake Skribly Tracker matching the
 * W3-A-T01 agent-sessions contract: verifies opt-in per-project default (off), session start,
 * waiting state posting, plan updates, STATE.md handoff activity, and session finish.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  finishTrackerSession,
  isProjectSessionSyncEnabled,
  postSessionActivity,
  postSessionHandoff,
  resetProjectSessionSync,
  setProjectSessionSyncEnabled,
  startTrackerSession,
  updateSessionPlan,
  type SessionFetcher
} from '../src/main/services/tracker-sessions'

afterEach(() => {
  resetProjectSessionSync()
})

describe('tracker-sessions sync (W3-A-T18)', () => {
  const target = { baseUrl: 'https://tracker.example.test', token: 'tok-test-123' }

  it('is off by default per project and sends nothing until enabled', async () => {
    const fetcher = vi.fn<SessionFetcher>()
    expect(isProjectSessionSyncEnabled('proj-1')).toBe(false)

    const started = await startTrackerSession(
      { projectId: 'proj-1', issueKey: 'DOCS-7', agentKind: 'claude-code', target },
      fetcher
    )
    expect(started).toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('posts start, waiting activity, plan update, STATE.md handoff, and finish to the Tracker API', async () => {
    setProjectSessionSyncEnabled('proj-1', true)
    const requests: Array<{ url: string; method: string; auth: string | null; body: unknown }> = []

    const fetcher = vi.fn<SessionFetcher>(async (url, init) => {
      const headers = new Headers(init.headers)
      const body = init.body ? JSON.parse(String(init.body)) : null
      requests.push({ url, method: init.method ?? 'GET', auth: headers.get('authorization'), body })
      if (url.endsWith('/issues/DOCS-7/agent-sessions')) {
        return new Response(
          JSON.stringify({
            data: { id: 'sess-42', issue_key: 'DOCS-7', state: 'started', plan: [] }
          }),
          { status: 201, headers: { 'content-type': 'application/json' } }
        )
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    })

    const session = await startTrackerSession(
      {
        projectId: 'proj-1',
        issueKey: 'DOCS-7',
        agentKind: 'claude-code',
        plan: [{ title: 'Inspect tests', state: 'doing' }],
        target
      },
      fetcher
    )
    expect(session?.id).toBe('sess-42')

    await postSessionActivity(
      { projectId: 'proj-1', sessionId: 'sess-42', kind: 'waiting', text: 'Waiting for approval', target },
      fetcher
    )
    await updateSessionPlan(
      {
        projectId: 'proj-1',
        sessionId: 'sess-42',
        plan: [{ title: 'Inspect tests', state: 'done' }],
        target
      },
      fetcher
    )
    await postSessionHandoff(
      { projectId: 'proj-1', sessionId: 'sess-42', stateMdText: '# STATE\nReady for review.\n', target },
      fetcher
    )
    await finishTrackerSession({ projectId: 'proj-1', sessionId: 'sess-42', outcome: 'completed', target }, fetcher)

    expect(requests.map((r) => [r.method, new URL(r.url).pathname])).toEqual([
      ['POST', '/api/v1/issues/DOCS-7/agent-sessions'],
      ['POST', '/api/v1/agent-sessions/sess-42/activity'],
      ['PUT', '/api/v1/agent-sessions/sess-42/plan'],
      ['POST', '/api/v1/agent-sessions/sess-42/activity'],
      ['POST', '/api/v1/agent-sessions/sess-42/finish']
    ])
    expect(requests.every((r) => r.auth === 'Bearer tok-test-123')).toBe(true)
    expect(requests[1]?.body).toEqual({ kind: 'waiting', text: 'Waiting for approval' })
    expect(requests[3]?.body).toEqual({ kind: 'handoff', text: '# STATE\nReady for review.\n' })
    expect(requests[4]?.body).toEqual({ outcome: 'completed' })
  })
})
