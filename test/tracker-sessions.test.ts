/*
 * Tests Tracker agent-session reporting (W3-A-T18) against a fake Tracker validating every request body against
 * core's W3-A-T01 contract schemas (`StartAgentSessionInput`, `PostAgentActivityInput`, `UpdateAgentPlanInput`,
 * `FinishAgentSessionInput`), persisted per-project opt-in toggle, and 64 KiB UTF-8 refusal.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AGENT_ACTIVITY_KINDS,
  AGENT_ACTIVITY_TEXT_MAX_BYTES,
  AGENT_KINDS,
  AGENT_PLAN_STEP_STATES,
  AGENT_SESSION_OUTCOMES,
  createFileToggleStore,
  finishTrackerSession,
  isTrackerSessionReportingEnabled,
  postTrackerSessionActivity,
  registerTrackerSessionStore,
  setTrackerSessionReporting,
  startTrackerAgentSession,
  updateTrackerSessionPlan,
  type TrackerAgentSession
} from '../src/main/services/tracker-sessions'

let dir = ''

function createFakeTracker() {
  let state: TrackerAgentSession['state'] = 'started'
  let plan: TrackerAgentSession['plan'] = []
  const activity: TrackerAgentSession['activity'] = []
  let finishedAt: string | null = null
  let outcome: TrackerAgentSession['outcome'] = null

  const snapshot = (): TrackerAgentSession => ({
    id: 'sess-01',
    issue_key: 'DOCS-12',
    project_id: 1,
    actor: { type: 'agent', kind: 'claude-code', installation_id: null, user_id: 7 },
    state,
    plan,
    activity,
    started_at: '2026-12-11T12:00:00+00:00',
    updated_at: '2026-12-11T12:01:00+00:00',
    finished_at: finishedAt,
    outcome
  })

  return async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input.href)
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>

    if (init?.method === 'POST' && url.pathname === '/api/v1/issues/DOCS-12/agent-sessions') {
      if (!(AGENT_KINDS as readonly string[]).includes(String(body.agent))) {
        return new Response('invalid agent', { status: 422 })
      }
      if (Array.isArray(body.plan)) plan = body.plan as TrackerAgentSession['plan']
      return new Response(JSON.stringify({ data: snapshot() }), { status: 201 })
    }

    if (init?.method === 'PUT' && url.pathname === '/api/v1/agent-sessions/sess-01/plan') {
      const steps = body.plan as Array<{ title?: unknown; state?: unknown }>
      const valid =
        Array.isArray(steps) &&
        steps.every(
          (s) =>
            typeof s.title === 'string' &&
            s.title.length > 0 &&
            (AGENT_PLAN_STEP_STATES as readonly string[]).includes(String(s.state))
        )
      if (!valid) return new Response('invalid plan', { status: 422 })
      plan = steps as TrackerAgentSession['plan']
      return new Response(JSON.stringify({ data: snapshot() }), { status: 200 })
    }

    if (init?.method === 'POST' && url.pathname === '/api/v1/agent-sessions/sess-01/activity') {
      const kind = String(body.kind)
      const text = String(body.text ?? '')
      if (
        !(AGENT_ACTIVITY_KINDS as readonly string[]).includes(kind) ||
        Buffer.byteLength(text, 'utf8') > AGENT_ACTIVITY_TEXT_MAX_BYTES
      ) {
        return new Response('invalid activity', { status: 422 })
      }
      state = kind === 'waiting' ? 'waiting' : 'working'
      activity.push({
        id: `act-${activity.length + 1}`,
        kind: kind as TrackerAgentSession['activity'][number]['kind'],
        text,
        at: '2026-12-11T12:01:00+00:00'
      })
      return new Response(JSON.stringify({ data: snapshot() }), { status: 200 })
    }

    if (init?.method === 'POST' && url.pathname === '/api/v1/agent-sessions/sess-01/finish') {
      if (!(AGENT_SESSION_OUTCOMES as readonly string[]).includes(String(body.outcome))) {
        return new Response('invalid outcome', { status: 422 })
      }
      outcome = body.outcome as TrackerAgentSession['outcome']
      state = outcome === 'failed' ? 'failed' : 'finished'
      finishedAt = '2026-12-11T12:02:00+00:00'
      return new Response(JSON.stringify({ data: snapshot() }), { status: 200 })
    }

    return new Response('not found', { status: 404 })
  }
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-t18-'))
  registerTrackerSessionStore(
    createFileToggleStore(path.join(dir, 'toggle.json')),
    createFileToggleStore(path.join(dir, 'messages.json'))
  )
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('Tracker agent session reporting (W3-A-T18)', () => {
  it('stays off by default and persists the per-project toggle across reloads', () => {
    expect(isTrackerSessionReportingEnabled('proj-1')).toBe(false)
    setTrackerSessionReporting('proj-1', true)
    expect(isTrackerSessionReportingEnabled('proj-1')).toBe(true)

    registerTrackerSessionStore(
      createFileToggleStore(path.join(dir, 'toggle.json')),
      createFileToggleStore(path.join(dir, 'messages.json'))
    )
    expect(isTrackerSessionReportingEnabled('proj-1')).toBe(true)
  })

  it('sends core-contract payloads for start, plan, handoff activity, and finish, and refuses >64 KiB UTF-8', async () => {
    const transport = createFakeTracker()
    const target = {
      baseUrl: 'https://tracker.skribly.pl',
      token: '1|test',
      projectId: 'proj-1',
      transport
    }

    expect(await startTrackerAgentSession(target, 'DOCS-12', 'claude-code')).toBeNull()

    setTrackerSessionReporting('proj-1', true)
    const started = await startTrackerAgentSession(target, 'DOCS-12', 'claude-code', [
      { title: 'Read issue', state: 'doing' }
    ])
    expect(started?.id).toBe('sess-01')

    const planned = await updateTrackerSessionPlan(target, 'sess-01', [
      { title: 'Read issue', state: 'done' },
      { title: 'Write handoff', state: 'doing' }
    ])
    expect(planned?.plan).toHaveLength(2)

    const handedOff = await postTrackerSessionActivity(target, 'sess-01', 'handoff', '# STATE.md\nZażółć gęślą jaźń\n')
    expect(handedOff?.activity[0]?.at).toBe('2026-12-11T12:01:00+00:00')

    const oversized = 'ą'.repeat(AGENT_ACTIVITY_TEXT_MAX_BYTES)
    await expect(postTrackerSessionActivity(target, 'sess-01', 'handoff', oversized)).rejects.toThrow(/64 KiB/)

    const finished = await finishTrackerSession(target, 'sess-01', 'completed')
    expect(finished?.state).toBe('finished')
    expect(finished?.outcome).toBe('completed')
  })
})
