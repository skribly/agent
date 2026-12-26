/*
 * Tests the wiring that posts agent session states and STATE.md hand-offs to Skribly Tracker (W3-A-T18) against a
 * fake Tracker reached through fetch: a pane of a task in a project that opted in opens a Tracker session, its
 * status changes arrive as activity (blocked as waiting), and its exit posts STATE.md as a handoff and finishes the
 * session. A project that also chose the work record (CR-M0-7) sends the hash of its AGENTS.md, what the conversation used
 * since the last report, with a resumed conversation's old tokens left out and a failed report sent again as it was (under
 * a new key after a refusal that can pass, not at all after one that cannot), and an approval with its keys hidden. A pane
 * restored after a restart goes on with its session, with keys the Tracker has not seen, when that is still open. A start
 * the Tracker refused for now (a monthly limit) or that did not arrive is tried again, and then the record holds what was
 * used and answered meanwhile; one refused for good is not. A token put in later, for the same account of the app, gets only
 * what came after it. Every body sent in these tests fits the inputs of core's API (the copy in
 * `test/fixtures/core`), so the contract holds without a server. A project that did not opt in, and a pane without a task,
 * send nothing. The pure helpers map statuses and cut a long STATE.md to 64 KiB without splitting a character.
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TerminalInfo } from '../src/shared/types'

const { account, events, files, root, used } = await vi.hoisted(async () => {
  const { EventEmitter: EE } = await import('node:events')
  const { mkdtempSync: mk } = await import('node:fs')
  const { tmpdir: tmp } = await import('node:os')
  const { join } = await import('node:path')
  return {
    account: { id: 'acc-1', token: 'token' },
    events: new EE(),
    files: new Map<string, unknown>(),
    used: new Map<string, unknown>(),
    root: mk(join(tmp(), 'skribly-reporter-'))
  }
})

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/pty', () => ({
  terminalEvents: events,
  readyForText: () => false,
  sendText: () => undefined,
  setPaneMessages: () => undefined,
  getTerminal: () => undefined
}))
vi.mock('../src/main/store', () => ({
  dataDir: () => root,
  getSecret: async () => account.token,
  readJson: (name: string, fallback: unknown) => files.get(name) ?? fallback,
  writeJson: (name: string, value: unknown) => files.set(name, value)
}))
vi.mock('../src/main/services/projects', () => ({
  getProject: (id: string) => ({ id, name: id, path: root, config: { trackerId: account.id } })
}))
vi.mock('../src/main/services/trackers', () => ({
  listAccounts: () =>
    ['acc-1', 'acc-2'].map((id) => ({ id, kind: 'skribly', name: id, url: 'http://tracker.test', hasSecret: true }))
}))
vi.mock('../src/main/services/tasks', () => ({
  taskDir: (projectPath: string, key: string) => path.join(projectPath, key),
  safeKey: (key: string) => key,
  localTasks: () => [],
  readTaskMeta: () => ({ key: 'WEB', title: 'T', trackerId: account.id })
}))
vi.mock('../src/main/services/usage', () => ({ usageSessionDetails: async () => used }))
vi.mock('../src/main/services/cost', () => ({ currentPrices: () => [] }))
vi.mock('../src/main/services/history-consent', () => ({ getHistoryConsent: () => ({}) }))
vi.mock('../src/main/services/settings', () => ({
  getSettings: () => ({ cost: { plans: { claude: { on: false }, codex: { on: false }, copilot: { on: false } } } })
}))
vi.mock('../src/main/services/task-state-file', () => ({ readTaskState: () => '# STATE\nEtap: gotowe' }))

import { activityFor, cutToLimit, startTrackerSessionReporter } from '../src/main/services/tracker-session-reporter'
import { setTrackerMessages, setTrackerSessionReporting } from '../src/main/services/tracker-sessions'
import { setWorkRecordMode } from '../src/main/services/tracker-work-records'
import { contractMisfits } from './helpers/tracker-contract'

interface Call {
  method: string
  path: string
  body: Record<string, unknown>
  key: string | null
  token: string | null
}

const calls: Call[] = []
let refuse = ''
let refusal = 503
let openSessions: object = {}

beforeEach(() => {
  calls.length = 0
  used.clear()
  refuse = ''
  refusal = 503
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.href)
    const refused = refuse !== '' && url.pathname.endsWith(refuse)
    if (refused) refuse = ''
    const headers = new Headers(init?.headers)
    calls.push({
      method: String(init?.method),
      path: url.pathname,
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      key: headers.get('idempotency-key'),
      token: headers.get('authorization')
    })
    if (refused) return new Response('{}', { status: refusal })
    if (url.pathname.startsWith('/api/v1/sync/')) return Response.json(openSessions)
    return new Response(JSON.stringify({ data: { id: 'sess-1' } }), { status: 200 })
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  const sent = calls.filter((call) => call.method === 'POST')
  const wrong = sent.flatMap((call) => contractMisfits(call.path, call.body))
  if (wrong.length > 0) throw new Error(wrong.join('\n'))
})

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

const total = (input: number) =>
  used.set('claude\u0000talk-1', {
    models: { 'some-model': { input, output: 1, cacheWrite: 0, cacheRead: 0 } },
    lastTs: 0,
    context: 0,
    messages: 1
  })
const recorded = (status: TerminalInfo['status']) => ({
  ...pane('p9', 'proj-rec', status, 'WEB-9'),
  agentSession: 'talk-1'
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

const plain = (status: TerminalInfo['status']) => ({
  ...pane('p7', 'proj-rec', status, 'WEB-7'),
  agent: 'gemini' as const
})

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

  it('sends the work record of a project that chose it, once and without a gap', async () => {
    writeFileSync(path.join(root, 'AGENTS.md'), '# Rules\n')
    const stop = startTrackerSessionReporter()
    setTrackerSessionReporting('proj-rec', true)
    setWorkRecordMode('proj-rec', 'subscription')
    total(1000)
    events.emit('status', recorded('working'))
    await settle()
    total(1200)
    refuse = '/usage'
    events.emit('status', recorded('done'))
    await settle()
    const key = ['sk', 'ant', 'a1b2'.repeat(12)].join('-')
    const approval = {
      question: 'Run it?',
      command: `deploy --with ${key}`,
      options: [],
      fingerprint: 'f',
      complete: true
    }
    events.emit('approval', { id: 'p9', approval, kind: 'no' })
    total(1250)
    events.emit('exit', { id: 'p9', exitCode: 0 })
    await settle()
    stop()
    const of = (kind: string) => calls.filter((call) => call.path === `/api/v1/agent-sessions/sess-1/${kind}`)
    expect(of('rules').map(({ body }) => body['name'])).toEqual(['AGENTS.md'])
    expect(of('usage').map((call) => [call.key, call.body['input_tokens'], call.body['output_tokens']])).toEqual([
      ['"sess-1:usage:1"', 200, 0],
      ['"sess-1:usage:1"', 200, 0],
      ['"sess-1:usage:3"', 50, 0]
    ])
    expect(of('usage')[1]?.body).toEqual(of('usage')[0]?.body)
    expect(of('usage')[0]?.body).toMatchObject({ source: 'subscription', amount: null })
    expect(of('approvals')[0]?.body).toMatchObject({ answer: 'denied', answered_by: { type: 'person' } })
    expect(String(of('approvals')[0]?.body['asked'])).not.toContain(key)
    expect(calls.at(-1)?.path).toBe('/api/v1/agent-sessions/sess-1/finish')
  })

  it('sends a refusal that can pass under a new key and drops one that cannot', async () => {
    const stop = startTrackerSessionReporter()
    setTrackerSessionReporting('proj-rec', true)
    setWorkRecordMode('proj-rec', 'api')
    total(100)
    events.emit('status', recorded('working'))
    await settle()
    total(110)
    ;[refuse, refusal] = ['/usage', 403]
    events.emit('status', recorded('done'))
    await settle()
    total(130)
    events.emit('status', recorded('working'))
    events.emit('status', recorded('done'))
    await settle()
    total(170)
    ;[refuse, refusal] = ['/usage', 422]
    events.emit('exit', { id: 'p9', exitCode: 0 })
    await settle()
    stop()
    const sent = calls.filter((call) => call.path.endsWith('/usage'))
    expect(sent.map((call) => [call.key, call.body['input_tokens']])).toEqual([
      ['"sess-1:usage:1"', 10],
      ['"sess-1:usage:2"', 10],
      ['"sess-1:usage:3"', 20],
      ['"sess-1:usage:4"', 40]
    ])
    expect(calls.at(-1)?.path).toBe('/api/v1/agent-sessions/sess-1/finish')
  })

  it('sends the rules and an approval that did not arrive again, also for an agent that keeps no counts', async () => {
    writeFileSync(path.join(root, 'AGENTS.md'), '# Rules\n')
    const approval = {
      question: 'Run it?',
      command: 'npm test',
      options: [],
      fingerprint: 'f',
      complete: true,
      questionWhole: true
    }
    const stop = startTrackerSessionReporter()
    setTrackerSessionReporting('proj-rec', true)
    setWorkRecordMode('proj-rec', 'api')
    refuse = '/rules'
    events.emit('status', plain('working'))
    await settle()
    ;[refuse, refusal] = ['/approvals', 429]
    events.emit('approval', { id: 'p7', approval, kind: 'yes' })
    await settle()
    events.emit('status', plain('done'))
    await settle()
    ;[refuse, refusal] = ['/approvals', 422]
    events.emit('approval', { id: 'p7', approval, kind: 'no' })
    await settle()
    events.emit('exit', { id: 'p7', exitCode: 0 })
    await settle()
    stop()
    const sent = (kind: string) => calls.filter((call) => call.path.endsWith(`/${kind}`))
    expect(sent('rules').map((call) => call.key)).toEqual(['"sess-1:rules"', '"sess-1:rules"'])
    expect(sent('rules')[1]?.body).toEqual(sent('rules')[0]?.body)
    expect(sent('approvals').map((call) => [call.key, call.body['answer'], call.body['asked']])).toEqual([
      ['"sess-1:approval:1"', 'allowed', 'Run it?\nnpm test'],
      ['"sess-1:approval:2"', 'allowed', 'Run it?\nnpm test'],
      ['"sess-1:approval:3"', 'denied', 'Run it?\nnpm test']
    ])
    expect(sent('usage')).toEqual([])
    expect(calls.at(-1)?.path).toBe('/api/v1/agent-sessions/sess-1/finish')
  })

  it('sends nothing that waited once the work record is switched off', async () => {
    writeFileSync(path.join(root, 'AGENTS.md'), '# Rules\n')
    const stop = startTrackerSessionReporter()
    setTrackerSessionReporting('proj-rec', true)
    setWorkRecordMode('proj-rec', 'api')
    refuse = '/rules'
    events.emit('status', recorded('working'))
    await settle()
    setWorkRecordMode('proj-rec', 'off')
    events.emit('status', recorded('done'))
    await settle()
    setWorkRecordMode('proj-rec', 'api')
    events.emit('exit', { id: 'p9', exitCode: 0 })
    await settle()
    stop()
    expect(calls.filter((call) => call.path.endsWith('/rules'))).toHaveLength(1)
  })

  it('starts later what was refused for now, with everything used and answered meanwhile', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-26T10:00:00Z'), toFake: ['Date'] })
    writeFileSync(path.join(root, 'AGENTS.md'), '# Rules\n')
    const approval = {
      question: 'Run it?',
      command: 'npm test',
      options: [],
      fingerprint: 'f',
      complete: true,
      questionWhole: true
    }
    const stop = startTrackerSessionReporter()
    setTrackerSessionReporting('proj-rec', true)
    setWorkRecordMode('proj-rec', 'api')
    total(100)
    ;[refuse, refusal] = ['/agent-sessions', 409]
    events.emit('status', recorded('working'))
    await settle()
    events.emit('approval', { id: 'p9', approval, kind: 'yes' })
    total(130)
    events.emit('status', recorded('done'))
    await settle()
    expect(calls.map((call) => call.path)).toEqual(['/api/v1/issues/WEB-9/agent-sessions'])
    vi.setSystemTime(new Date('2026-12-26T10:01:00Z'))
    ;[refuse, refusal] = ['/agent-sessions', 503]
    events.emit('status', recorded('working'))
    await settle()
    total(150)
    vi.setSystemTime(new Date('2026-12-26T10:02:00Z'))
    events.emit('status', recorded('done'))
    await settle()
    events.emit('exit', { id: 'p9', exitCode: 0 })
    await settle()
    stop()
    vi.useRealTimers()
    const starts = calls.filter((call) => call.path.endsWith('/agent-sessions'))
    expect(starts).toHaveLength(3)
    expect(starts[0]?.key).not.toBe(starts[1]?.key)
    expect(starts[1]?.key).toBe(starts[2]?.key)
    const sent = (kind: string) => calls.filter((call) => call.path === `/api/v1/agent-sessions/sess-1/${kind}`)
    expect(sent('rules')).toHaveLength(1)
    expect(sent('usage').map((call) => call.body['input_tokens'])).toEqual([50])
    expect(sent('approvals').map((call) => [call.body['answer'], call.body['at']])).toEqual([
      ['allowed', '2026-12-26T10:00:00.000Z']
    ])
    expect(sent('finish')).toHaveLength(1)
  })

  it('sends nothing with a token that was put in later but what came after it', async () => {
    writeFileSync(path.join(root, 'AGENTS.md'), '# Rules\n')
    const approval = { question: 'Run it?', options: [], fingerprint: 'f', complete: true, questionWhole: true }
    const stop = startTrackerSessionReporter()
    setTrackerSessionReporting('proj-rec', true)
    setWorkRecordMode('proj-rec', 'api')
    total(100)
    ;[refuse, refusal] = ['/agent-sessions', 409]
    events.emit('status', recorded('working'))
    await settle()
    events.emit('approval', { id: 'p9', approval, kind: 'yes' })
    total(130)
    account.token = 'second'
    events.emit('status', recorded('blocked'))
    await settle()
    total(150)
    events.emit('status', recorded('done'))
    await settle()
    account.token = 'third'
    total(190)
    events.emit('exit', { id: 'p9', exitCode: 0 })
    await settle()
    account.token = 'token'
    stop()
    expect(calls.map((call) => call.token)).toEqual(['Bearer token', ...calls.slice(1).map(() => 'Bearer second')])
    const sent = (kind: string) => calls.filter((call) => call.path.endsWith(`/${kind}`))
    expect(sent('approvals')).toEqual([])
    expect(sent('usage').map((call) => call.body['input_tokens'])).toEqual([20])
    expect(sent('agent-sessions')).toHaveLength(2)
    expect(sent('finish')).toEqual([])
  })

  it('tries the start again when the pane ends, and never after a refusal for good', async () => {
    const stop = startTrackerSessionReporter()
    setTrackerSessionReporting('proj-on', true)
    ;[refuse, refusal] = ['/agent-sessions', 503]
    events.emit('status', pane('p14', 'proj-on', 'working', 'WEB-14'))
    await settle()
    events.emit('exit', { id: 'p14', exitCode: 0 })
    await settle()
    expect(calls.at(-1)?.path).toBe('/api/v1/agent-sessions/sess-1/finish')
    calls.length = 0
    ;[refuse, refusal] = ['/agent-sessions', 404]
    events.emit('status', pane('p15', 'proj-on', 'working', 'WEB-15'))
    await settle()
    events.emit('status', pane('p15', 'proj-on', 'done', 'WEB-15'))
    events.emit('exit', { id: 'p15', exitCode: 0 })
    await settle()
    stop()
    expect(calls.map((call) => call.path)).toEqual(['/api/v1/issues/WEB-15/agent-sessions'])
  })

  it('keeps the work record apart from the session reporting', async () => {
    const stop = startTrackerSessionReporter()
    setTrackerSessionReporting('proj-on', true)
    events.emit('status', { ...pane('p8', 'proj-on', 'working', 'WEB-8'), agentSession: 'talk-8' })
    events.emit('status', { ...pane('p8', 'proj-on', 'done', 'WEB-8'), agentSession: 'talk-8' })
    events.emit('exit', { id: 'p8', exitCode: 0 })
    await settle()
    stop()
    expect(calls.filter(({ path: to }) => /\/(usage|approvals|rules)$/u.test(to))).toEqual([])
    expect(setWorkRecordMode('proj-on', 'nonsense')).toBe('off')
  })

  it('goes on with the open session of a pane restored after a restart', async () => {
    setTrackerSessionReporting('proj-rec', true)
    setTrackerMessages('proj-rec', true)
    setWorkRecordMode('proj-rec', 'subscription')
    openSessions = { items: [{ id: 'sess-0', state: 'waiting', activity: [] }], deleted: [], syncId: 's1', more: false }
    files.set('tracker-replies', {
      p9: { session: 'sess-0', issue: 'WEB-9', project: 'proj-rec', account: 'acc-1', at: Date.now(), handed: [] }
    })
    const stop = startTrackerSessionReporter()
    total(10)
    events.emit('status', recorded('working'))
    await settle()
    total(30)
    events.emit('status', recorded('done'))
    await settle()
    events.emit('exit', { id: 'p9', exitCode: 0 })
    await settle()
    events.emit('status', recorded('exited'))
    await settle()
    stop()
    expect(calls[0]?.path).toBe('/api/v1/sync/issues/WEB-9/agent-sessions')
    expect(calls.filter((call) => call.path.endsWith('/agent-sessions') && call.method === 'POST')).toEqual([])
    const usage = calls.find((call) => call.path === '/api/v1/agent-sessions/sess-0/usage')
    expect(usage?.key).toMatch(/^"sess-0:usage:\d{13}"$/u)
    expect(calls.at(-1)?.path).toBe('/api/v1/agent-sessions/sess-0/finish')
    expect(files.get('tracker-replies')).toEqual({})
  })

  it('does not read the sessions of the issue while only the reporting is on', async () => {
    setTrackerSessionReporting('proj-rec', true)
    setTrackerMessages('proj-rec', false)
    openSessions = { items: [{ id: 'sess-0', state: 'waiting', activity: [] }], deleted: [], syncId: 's1', more: false }
    files.set('tracker-replies', {
      p12: { session: 'sess-0', issue: 'WEB-12', project: 'proj-rec', account: 'acc-1', at: Date.now(), handed: [] }
    })
    const stop = startTrackerSessionReporter()
    events.emit('status', pane('p12', 'proj-rec', 'working', 'WEB-12'))
    await settle()
    events.emit('exit', { id: 'p12', exitCode: 0 })
    await settle()
    stop()
    expect(calls[0]?.path).toBe('/api/v1/issues/WEB-12/agent-sessions')
    expect(calls.filter((call) => call.path.includes('/sync/'))).toEqual([])
  })

  it('tells a session only to the tracker account it was opened with', async () => {
    setTrackerSessionReporting('proj-on', true)
    const stop = startTrackerSessionReporter()
    events.emit('status', pane('p13', 'proj-on', 'working', 'WEB-13'))
    await settle()
    const before = calls.length
    account.id = 'acc-2'
    events.emit('status', pane('p13', 'proj-on', 'done', 'WEB-13'))
    events.emit('exit', { id: 'p13', exitCode: 0 })
    await settle()
    stop()
    account.id = 'acc-1'
    expect(before).toBeGreaterThan(0)
    expect(calls).toHaveLength(before)
  })

  it('does not follow the answers for a pane that ended while its session was opening', async () => {
    files.delete('tracker-replies')
    setTrackerSessionReporting('proj-on', true)
    const stop = startTrackerSessionReporter()
    events.emit('status', pane('p11', 'proj-on', 'working', 'WEB-11'))
    events.emit('exit', { id: 'p11', exitCode: 0 })
    await settle()
    stop()
    expect(calls.at(-1)?.path).toBe('/api/v1/agent-sessions/sess-1/finish')
    expect(files.has('tracker-replies')).toBe(false)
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
