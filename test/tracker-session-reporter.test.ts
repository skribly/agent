/*
 * Tests the wiring that posts agent session states and STATE.md hand-offs to Skribly Tracker (W3-A-T18) against a
 * fake Tracker reached through fetch: a pane of a task in a project that opted in opens a Tracker session, its
 * status changes arrive as activity (blocked as waiting), and its exit posts STATE.md as a handoff and finishes the
 * session. A project that did not opt in, and a pane without a task, send nothing. The pure helpers map statuses
 * and cut a long STATE.md to 64 KiB without splitting a character.
 */
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TerminalInfo } from '../src/shared/types'

const { events, root } = await vi.hoisted(async () => {
  const { EventEmitter: EE } = await import('node:events')
  const { mkdtempSync: mk } = await import('node:fs')
  const { tmpdir: tmp } = await import('node:os')
  const { join } = await import('node:path')
  return { events: new EE(), root: mk(join(tmp(), 'skribly-reporter-')) }
})

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/pty', () => ({ terminalEvents: events }))
vi.mock('../src/main/store', () => ({
  dataDir: () => root,
  getSecret: async () => 'token'
}))
vi.mock('../src/main/services/projects', () => ({
  getProject: (id: string) => ({ id, name: id, path: root, config: { trackerId: 'acc-1' } })
}))
vi.mock('../src/main/services/trackers', () => ({
  listAccounts: () => [{ id: 'acc-1', kind: 'skribly', name: 'Tracker', url: 'http://tracker.test', hasSecret: true }]
}))
vi.mock('../src/main/services/tasks', () => ({
  taskDir: (projectPath: string, key: string) => path.join(projectPath, key)
}))
vi.mock('../src/main/services/task-state-file', () => ({ readTaskState: () => '# STATE\nEtap: gotowe' }))

import { activityFor, cutToLimit, startTrackerSessionReporter } from '../src/main/services/tracker-session-reporter'
import { setTrackerSessionReporting } from '../src/main/services/tracker-sessions'

interface Call {
  method: string
  path: string
  body: Record<string, unknown>
}

const calls: Call[] = []

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.href)
    calls.push({
      method: String(init?.method),
      path: url.pathname,
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    })
    return new Response(JSON.stringify({ data: { id: 'sess-1' } }), { status: 200 })
  })
})

afterEach(() => vi.unstubAllGlobals())

const pane = (id: string, projectId: string, status: TerminalInfo['status'], taskKey?: string): TerminalInfo => ({
  id,
  kind: 'claude',
  title: 'Claude',
  cwd: root,
  projectId,
  ...(taskKey ? { taskKey } : {}),
  status,
  startedAt: new Date().toISOString(),
  agent: 'claude',
  seen: true
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

describe('tracker session reporter', () => {
  it('maps pane statuses to activity and cuts text on a character boundary', () => {
    expect(activityFor('blocked')).toEqual({ kind: 'waiting', text: 'waiting for you' })
    expect(activityFor('working')?.kind).toBe('message')
    expect(activityFor('starting')).toBeUndefined()
    const cut = cutToLimit('ą'.repeat(10), 5)
    expect(cut).toBe('ąą')
  })

  it('reports an opted-in task pane from start to the STATE.md hand-off', async () => {
    const stop = startTrackerSessionReporter()
    setTrackerSessionReporting('proj-on', true)
    events.emit('status', pane('p1', 'proj-on', 'starting', 'WEB-1'))
    events.emit('status', pane('p1', 'proj-on', 'working', 'WEB-1'))
    events.emit('status', pane('p1', 'proj-on', 'blocked', 'WEB-1'))
    await settle()
    events.emit('status', pane('p1', 'proj-on', 'exited', 'WEB-1'))
    events.emit('exit', { id: 'p1', exitCode: 0 })
    await settle()
    stop()
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /api/v1/issues/WEB-1/agent-sessions',
      'POST /api/v1/agent-sessions/sess-1/activity',
      'POST /api/v1/agent-sessions/sess-1/activity',
      'POST /api/v1/agent-sessions/sess-1/activity',
      'POST /api/v1/agent-sessions/sess-1/finish'
    ])
    expect(calls[0]?.body).toEqual({ agent: 'claude-code' })
    expect(calls[2]?.body).toEqual({ kind: 'waiting', text: 'waiting for you' })
    expect(calls[3]?.body).toMatchObject({ kind: 'handoff' })
    expect(String(calls[3]?.body.text)).toContain('Etap: gotowe')
    expect(calls[4]?.body).toEqual({ outcome: 'completed' })
  })

  it('sends nothing for a project that did not opt in or a pane without a task', async () => {
    const stop = startTrackerSessionReporter()
    events.emit('status', pane('p2', 'proj-off', 'working', 'WEB-2'))
    events.emit('exit', { id: 'p2', exitCode: 0 })
    setTrackerSessionReporting('proj-on', true)
    events.emit('status', pane('p3', 'proj-on', 'working'))
    events.emit('exit', { id: 'p3', exitCode: 1 })
    await settle()
    stop()
    expect(calls).toEqual([])
  })
})
