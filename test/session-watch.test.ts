/*
 * Tests of the watch over sessions with the app around it faked and real session files in a temporary home: two
 * sessions on the same files, a failing command, the consent, a hidden window, chats and ACP panes, putting a warning
 * away and stopping an agent.
 */
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as SessionTail from '../src/main/services/session-tail'
import type { TerminalInfo, TerminalStatus } from '../src/shared/types'

const fake = vi.hoisted(() => ({
  panes: [] as unknown[],
  acp: [] as unknown[],
  consent: {} as Record<string, boolean>,
  shown: true
}))
const emit = vi.hoisted(() => vi.fn<(name: string, payload: unknown) => void>())
const noticeSession = vi.hoisted(() => vi.fn<(notice: { id: string; waits: () => boolean }) => void>())
const writeTerminal = vi.hoisted(() => vi.fn<(id: string, data: string) => void>())
const readTerminal = vi.hoisted(() => vi.fn<(id: string) => string>(() => ''))
const cancelAcpTurn = vi.hoisted(() => vi.fn<(id: string) => boolean>(() => true))
const reads = vi.hoisted(() => new Set<Promise<unknown>>())
const terminalEvents = new EventEmitter()

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [{ isVisible: () => fake.shown, isMinimized: () => false }] }
}))
vi.mock('../src/main/bus', () => ({ emit }))
vi.mock('../src/main/services/notices', () => ({ noticeSession }))
vi.mock('../src/main/services/session-tail', async (original) => {
  const real = await original<typeof SessionTail>()
  const readTail: typeof real.readTail = (...input) => {
    const read = real.readTail(...input).finally(() => reads.delete(read))
    reads.add(read)
    return read
  }
  return { ...real, readTail }
})
vi.mock('../src/main/services/history-consent', () => ({ getHistoryConsent: () => fake.consent }))
vi.mock('../src/main/services/acp/panes', () => ({
  listAcpPanes: () => fake.acp,
  isAcpPaneId: (id: string) => id.startsWith('acp-'),
  cancelAcpTurn
}))
vi.mock('../src/main/services/pty', () => ({
  terminalEvents,
  writeTerminal,
  readTerminal,
  listTerminals: () => fake.panes,
  getTerminal: (id: string) => (fake.panes as TerminalInfo[]).find((pane) => pane.id === id)
}))

const { dismissWarning, forgetSession, interruptPane, sessionWarnings, watchSessions } =
  await import('../src/main/services/session-watch')
const { workFeed } = await import('../src/main/services/work-feed')
const { claudeProjectKey } = await import('../src/main/services/native-sessions')

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
let home = ''
let repo = ''
let stop: () => void

const fileOf = (session: string): string => path.join(home, 'projects', claudeProjectKey(repo), `${session}.jsonl`)

const line = (type: string, content: unknown): string =>
  `${JSON.stringify({ type, timestamp: new Date().toISOString(), message: { content: [content] } })}\n`

let calls = 0
const work = (name: string, input: unknown, failed = false): string => {
  calls += 1
  const id = `c${calls}`
  return (
    line('assistant', { type: 'tool_use', id, name, input }) +
    line('user', { type: 'tool_result', tool_use_id: id, content: failed ? 'Exit code 1' : 'ok', is_error: failed })
  )
}
const edit = (file: string): string => work('Edit', { file_path: path.join(repo, file) })
const run = (command: string, failed = true): string => work('Bash', { command }, failed)

const pane = (id: string, agentSession: string, extra: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id,
  kind: 'claude',
  agent: 'claude',
  agentSession,
  title: `Pane ${id}`,
  cwd: repo,
  status: 'idle',
  startedAt: '',
  seen: true,
  ...extra
})

const setStatus = (id: string, status: TerminalStatus): void => {
  const info = [...(fake.panes as TerminalInfo[]), ...(fake.acp as TerminalInfo[])].find((one) => one.id === id)
  if (!info) throw new Error(id)
  info.status = status
  terminalEvents.emit('status', { ...info })
}

const readsDone = async (): Promise<void> => {
  await new Promise((resolve) => setImmediate(resolve))
  if (reads.size === 0) return
  await Promise.allSettled(reads)
  await readsDone()
}

const settle = async (ms = 4100): Promise<void> => {
  vi.advanceTimersByTime(ms)
  await readsDone()
}

const wrote = async (id: string, session: string, text: string): Promise<void> => {
  fs.appendFileSync(fileOf(session), text)
  terminalEvents.emit('data', id)
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-watch-')))
  repo = path.join(home, 'repo')
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true })
  fs.mkdirSync(path.dirname(fileOf(A)), { recursive: true })
  for (const session of [A, B]) fs.writeFileSync(fileOf(session), '')
  vi.stubEnv('CLAUDE_CONFIG_DIR', home)
  Object.assign(fake, { panes: [pane('a', A), pane('b', B)], acp: [], consent: { claude: true }, shown: true })
  for (const mock of [emit, noticeSession, writeTerminal, cancelAcpTurn]) mock.mockClear()
  readTerminal.mockReset().mockReturnValue('')
  stop = watchSessions()
})
afterEach(() => {
  stop()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  fs.rmSync(home, { recursive: true, force: true })
})

describe('two sessions on the same files', () => {
  it('warns both as soon as the second one changes the file, and says it once', async () => {
    setStatus('a', 'working')
    setStatus('b', 'working')
    await wrote('a', A, edit('src/x.ts') + edit('src/own.ts'))
    expect(sessionWarnings()).toEqual({})
    await wrote('b', B, edit('src/x.ts'))
    const file = path.join('src', 'x.ts')
    expect(sessionWarnings()).toEqual({
      a: { conflict: { files: [file], sessions: ['b'] } },
      b: { conflict: { files: [file], sessions: ['a'] } }
    })
    await wrote('b', B, run('ls', false))
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith('session:warnings', sessionWarnings())
    expect(noticeSession).not.toHaveBeenCalled()
  })

  it('says nothing about turns one after another or about what was done before the turn', async () => {
    fs.appendFileSync(fileOf(B), edit('src/x.ts'))
    vi.advanceTimersByTime(60_000)
    setStatus('a', 'working')
    await wrote('a', A, edit('src/x.ts'))
    setStatus('a', 'done')
    await settle()
    vi.advanceTimersByTime(60_000)
    setStatus('b', 'working')
    await wrote('b', B, edit('src/x.ts'))
    expect(sessionWarnings()).toEqual({})
  })

  it('takes a short pause of the screen for the same turn', async () => {
    setStatus('a', 'working')
    setStatus('b', 'working')
    await wrote('a', A, edit('src/x.ts'))
    setStatus('a', 'idle')
    await settle(3000)
    setStatus('a', 'working')
    await wrote('b', B, edit('src/x.ts'))
    expect(Object.keys(sessionWarnings())).toEqual(['a', 'b'])
  })

  it('puts the file away for both, and warns again about another file', async () => {
    setStatus('a', 'working')
    setStatus('b', 'working')
    await wrote('a', A, edit('src/x.ts') + edit('src/y.ts'))
    await wrote('b', B, edit('src/x.ts'))
    dismissWarning('a', 'conflict')
    expect(sessionWarnings()).toEqual({})
    await wrote('b', B, edit('src/y.ts'))
    expect(sessionWarnings().a.conflict?.files).toEqual([path.join('src', 'y.ts')])
    forgetSession('b')
    expect(sessionWarnings()).toEqual({})
  })
})

describe('a command that keeps failing', () => {
  beforeEach(() => void fake.panes.pop())

  it('offers to stop, tells it once, and is over when the turn ends', async () => {
    setStatus('a', 'working')
    await wrote('a', A, run('npm test') + run('npm test'))
    expect(sessionWarnings()).toEqual({})
    await wrote('a', A, run('npm test'))
    expect(sessionWarnings()).toEqual({ a: { retry: { command: 'npm test', times: 3 } } })
    await wrote('a', A, run('npm test'))
    expect(noticeSession).toHaveBeenCalledTimes(1)
    const { waits, ...notice } = noticeSession.mock.calls[0][0]
    expect(notice).toEqual({ id: 'a', title: 'Pane a', status: 'retry' })
    expect(waits()).toBe(true)
    setStatus('a', 'done')
    expect(sessionWarnings()).toEqual({})
    expect(waits()).toBe(false)
  })

  it('tells what it read in a short pause as soon as the turn goes on', async () => {
    setStatus('a', 'working')
    setStatus('a', 'idle')
    await wrote('a', A, run('npm test') + run('npm test') + run('npm test'))
    expect(emit).not.toHaveBeenCalled()
    setStatus('a', 'working')
    expect(emit).toHaveBeenCalledExactlyOnceWith('session:warnings', {
      a: { retry: { command: 'npm test', times: 3 } }
    })
  })

  it('leaves the command alone for this turn once the person let it go on', async () => {
    setStatus('a', 'working')
    await wrote('a', A, run('npm test') + run('npm test') + run('npm test'))
    dismissWarning('a', 'retry')
    await wrote('a', A, run('npm test'))
    expect(sessionWarnings()).toEqual({})
    await wrote('a', A, run('npm run lint') + run('npm run lint') + run('npm run lint'))
    expect(sessionWarnings().a.retry?.command).toBe('npm run lint')
  })
})

describe('two terminals of one agent in one folder', () => {
  it('report a failing command only where the screen shows it, however it is wrapped', async () => {
    const command = 'npm test -- test/session-watch.test.ts'
    setStatus('a', 'working')
    setStatus('b', 'working')
    await wrote('a', A, run(command) + run(command) + run(command))
    expect(sessionWarnings()).toEqual({})
    readTerminal.mockImplementation((id) => (id === 'a' ? '● Bash(npm test -- test/ses\n │ sion-watch.test.ts)' : ''))
    expect(sessionWarnings()).toEqual({ a: { retry: { command, times: 3 } } })
  })
})

describe('what is read', () => {
  beforeEach(() => void fake.panes.pop())

  it('nothing without the consent, on another machine, for a shell or a hidden pane', async () => {
    fake.consent = { claude: false }
    setStatus('a', 'working')
    await wrote('a', A, run('npm test') + run('npm test') + run('npm test'))
    expect(sessionWarnings()).toEqual({})
    fake.consent = { claude: true }
    fake.panes = [
      pane('m', A, { machine: 'server' }),
      pane('h', A, { hidden: true }),
      pane('s', A, { kind: 'shell', agent: undefined })
    ]
    for (const id of ['m', 'h', 's']) {
      setStatus(id, 'working')
      terminalEvents.emit('data', id)
    }
    await settle()
    expect(sessionWarnings()).toEqual({})
  })

  it('nothing while the window is hidden, and the rest once it is back', async () => {
    fake.shown = false
    setStatus('a', 'working')
    await wrote('a', A, run('npm test') + run('npm test') + run('npm test'))
    expect(sessionWarnings()).toEqual({})
    fake.shown = true
    terminalEvents.emit('data', 'a')
    await settle()
    expect(sessionWarnings().a.retry?.times).toBe(3)
  })
})

describe('chats and ACP panes', () => {
  it('watches a chat by its stream until its last run ends', () => {
    const send = (text: string): void => {
      for (const one of text.trim().split('\n')) workFeed.emit('line', 'chat', one)
    }
    workFeed.emit('line', 'chat', run('npm test').trim())
    workFeed.emit('start', 'chat', repo)
    workFeed.emit('start', 'chat', repo)
    workFeed.emit('end', 'chat')
    send(run('npm test') + run('npm test') + run('npm test'))
    expect(sessionWarnings()).toEqual({ chat: { retry: { command: 'npm test', times: 3 } } })
    expect(noticeSession).not.toHaveBeenCalled()
    workFeed.emit('end', 'chat')
    expect(sessionWarnings()).toEqual({})
  })

  it('gives the title of a step of a pipeline, which the interface has no session for', () => {
    const at = (id: string, text: string): void => {
      for (const one of text.trim().split('\n')) workFeed.emit('line', id, one)
    }
    workFeed.emit('start', 'chat', repo)
    workFeed.emit('start', 'pipeline:r:build', repo, 'Build (Release)')
    at('pipeline:r:build', edit('src/x.ts'))
    expect(sessionWarnings()).toEqual({})
    at('chat', edit('src/x.ts'))
    const files = [path.join('src', 'x.ts')]
    expect(sessionWarnings()).toEqual({
      chat: { conflict: { files, sessions: ['pipeline:r:build'] } },
      'pipeline:r:build': { title: 'Build (Release)', conflict: { files, sessions: ['chat'] } }
    })
  })

  it('finds a chat and an ACP pane on one file', () => {
    fake.acp = [pane('acp-1', '', { kind: 'shell', agent: undefined, acp: { agentId: 'g', name: 'G' } })]
    setStatus('acp-1', 'working')
    workFeed.emit('start', 'chat', repo)
    for (const one of edit('src/x.ts').trim().split('\n')) workFeed.emit('line', 'chat', one)
    const locations = [{ path: path.join(repo, 'src/x.ts') }]
    workFeed.emit('acp', 'acp-1', { sessionUpdate: 'tool_call', toolCallId: 't', kind: 'edit', locations })
    expect(sessionWarnings()).toEqual({})
    workFeed.emit('acp', 'acp-1', { sessionUpdate: 'tool_call_update', toolCallId: 't', status: 'completed' })
    expect(Object.keys(sessionWarnings()).toSorted()).toEqual(['acp-1', 'chat'])
  })
})

describe('stopping an agent', () => {
  it('sends Esc only to an agent that works or asks, and cancels a turn over ACP', async () => {
    expect(interruptPane('a')).toBe(false)
    expect(interruptPane('gone')).toBe(false)
    expect(writeTerminal).not.toHaveBeenCalled()
    setStatus('a', 'working')
    expect(interruptPane('a')).toBe(true)
    await vi.advanceTimersByTimeAsync(500)
    expect(writeTerminal).toHaveBeenCalledExactlyOnceWith('a', '\u001b')
    expect(interruptPane('acp-1')).toBe(true)
    expect(cancelAcpTurn).toHaveBeenCalledWith('acp-1')
  })

  it('presses the key of the agent, and again when its screen asks for that', async () => {
    fake.panes = [
      pane('goose', B, { kind: 'goose', agent: 'goose', status: 'working' }),
      pane('opencode', B, { kind: 'opencode', agent: 'opencode', status: 'working' }),
      pane('own', B, { kind: 'custom:mine', agent: undefined, status: 'working' }),
      pane('shell', B, { kind: 'shell', agent: undefined, status: 'working' })
    ]
    readTerminal.mockImplementation((id: string) => (id === 'opencode' ? '■■■⬝ esc again to interrupt' : 'Working'))
    expect(['goose', 'opencode', 'own', 'shell'].map(interruptPane)).toEqual([true, true, true, false])
    await vi.advanceTimersByTimeAsync(500)
    expect(writeTerminal.mock.calls).toEqual([
      ['goose', '\u0003'],
      ['opencode', '\u001b'],
      ['own', '\u001b'],
      ['opencode', '\u001b']
    ])
  })
})
