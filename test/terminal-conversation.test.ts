/*
 * Tests which conversation a terminal belongs to, with a stand-in terminal, session files in a temporary folder and
 * a clock that the test moves; the files are as old as that clock says. A new Claude Code pane is started with an id of its own and knows that conversation as
 * soon as its file is there; two panes of one folder never take each other's, also when the second one speaks first or
 * the first one leaves its conversation with /clear. After a restart of the app a conversation that had begun comes
 * back, one in which nothing was said does not, and a pane that tmux kept alive still knows its own.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type * as Env from '../src/main/env'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  written: [] as string[],
  files: new Map<string, unknown>(),
  tmux: false,
  kept: ''
}))
const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-conversation-'))

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/bus', () => ({ emit: () => undefined }))
vi.mock('../src/main/store', () => ({
  dataDir: () => path.join(root, 'data'),
  hasSecret: () => false,
  readJson: <T>(name: string, fallback: T): T => (h.files.has(name) ? (h.files.get(name) as T) : fallback),
  writeJson: <T>(name: string, value: T): T => (h.files.set(name, JSON.parse(JSON.stringify(value))), value)
}))
vi.mock('../src/main/env', async (original) => {
  const real = await original<typeof Env>()
  return {
    ...real,
    which: (name: string) => (name === 'tmux' ? (h.tmux ? '/usr/bin/tmux' : undefined) : real.which(name)),
    run: async () => ({ code: h.tmux ? 0 : 1, stdout: h.kept, stderr: '' })
  }
})
vi.mock('@lydell/node-pty', () => ({
  spawn: () => {
    const at = h.written.push('') - 1
    return {
      pid: 1,
      process: 'claude',
      onData: (listener: (text: string) => void) => void setTimeout(() => listener('$ '), 10),
      onExit: () => undefined,
      write: (text: string) => void (h.written[at] += text),
      resize: () => undefined,
      kill: () => undefined
    }
  }
}))

const {
  applyHookState,
  createTerminal,
  getTerminal,
  killAll,
  killTerminal,
  listTerminals,
  restoreSessions,
  writeTerminal
} = await import('../src/main/services/pty')
const { getSettings } = await import('../src/main/services/settings')
const { claudeProjectKey } = await import('../src/main/services/native-sessions')
const { tmuxAttach } = await import('../src/shared/keep-sessions')

const folder = path.join(root, 'shop')
const sessionPath = (id: string) => path.join(root, '.claude', 'projects', claudeProjectKey(folder), `${id}.jsonl`)
const born = new Map<string, number>()
const realStat = fs.statSync
const says = (id: string) => {
  fs.mkdirSync(path.dirname(sessionPath(id)), { recursive: true })
  if (!born.has(sessionPath(id))) born.set(sessionPath(id), Date.now())
  fs.appendFileSync(sessionPath(id), '{}\n')
  fs.utimesSync(sessionPath(id), new Date(), new Date())
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const givenTo = (at: number) => /--session-id ([0-9a-f-]{36})/.exec(h.written[at])?.[1] ?? ''
const known = (id: string) => getTerminal(id)?.agentSession
const open = async (kind: 'claude' | 'codex' = 'claude') => {
  const info = await createTerminal({ kind, cwd: folder })
  await wait(4500)
  return { id: info.id, given: givenTo(h.written.length - 1) }
}
const turn = async (pane: string, conversation: string, text = 'Hello') => {
  writeTerminal(pane, `${text}\r`)
  await wait(50)
  says(conversation)
  applyHookState(pane, 'working')
  await wait(7000)
  says(conversation)
  applyHookState(pane, 'done')
  await wait(6000)
}
const NEXT = '99999999-9999-4999-8999-999999999999'
const saved = (conversation: string, more: object = {}) =>
  h.files.set('sessions', [
    { id: 'pane-1', kind: 'claude', agent: 'claude', cwd: folder, title: 'Shop', conversation, ...more }
  ])

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(fs, 'statSync').mockImplementation(((file: string) => {
    const found = realStat(file)
    const at = born.get(file)
    return at === undefined ? found : Object.assign(found, { birthtimeMs: at })
  }) as typeof fs.statSync)
  vi.stubEnv('CLAUDE_CONFIG_DIR', path.join(root, '.claude'))
  fs.mkdirSync(folder, { recursive: true })
  h.written.length = 0
  h.files.clear()
  h.tmux = false
  h.kept = ''
})
afterEach(async () => {
  for (const t of listTerminals()) killTerminal(t.id)
  await wait(1500)
  fs.rmSync(path.join(root, '.claude'), { recursive: true, force: true })
  born.clear()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

describe('the conversation of a new terminal', () => {
  it('is given to Claude Code at the start and known once something was said', async () => {
    const pane = await open()
    expect(pane.given).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/)
    expect(known(pane.id)).toBeUndefined()
    writeTerminal(pane.id, 'Hello\r')
    says(pane.given)
    applyHookState(pane.id, 'working')
    await wait(3500)
    expect(getTerminal(pane.id)?.status).toBe('working')
    expect(known(pane.id)).toBe(pane.given)
  })

  it('is not given with a resumed session, nor to an agent that has no such option', async () => {
    await createTerminal({ kind: 'claude', cwd: folder, resume: NEXT })
    await open('codex')
    expect(h.written[0]).toContain(`--resume ${NEXT}`)
    expect(h.written.join(' ')).not.toContain('--session-id')
  })

  it('takes the id that the caller has chosen', async () => {
    const info = await createTerminal({ kind: 'claude', cwd: folder }, { args: ['--session-id', NEXT] })
    says(NEXT)
    await wait(4500)
    expect(h.written[0].match(/--session-id/g)).toHaveLength(1)
    expect(known(info.id)).toBe(NEXT)
  })

  it('stays with its terminal when the other one in the folder speaks first', async () => {
    const first = await open()
    const second = await open()
    await turn(second.id, second.given)
    expect(known(first.id)).toBeUndefined()
    await turn(first.id, first.given)
    expect([known(first.id), known(second.id)]).toEqual([first.given, second.given])
  })
})

describe('a terminal whose conversation was not given', () => {
  it('does not take the one of a new terminal in the folder', async () => {
    const byHand = await createTerminal({ kind: 'shell', cwd: folder })
    await wait(500)
    const info = await createTerminal({ kind: 'claude', cwd: folder })
    await wait(1000)
    const given = givenTo(1)
    says(given)
    await wait(10_000)
    expect(getTerminal(byHand.id)?.agent).toBe('claude')
    expect([known(byHand.id), known(info.id)]).toEqual([undefined, given])
    says(NEXT)
    await wait(20_000)
    expect([known(byHand.id), known(info.id)]).toEqual([NEXT, given])
  })
})

describe('a conversation begun later with /clear', () => {
  it('goes to the terminal it was typed in, not to one that is between turns', async () => {
    const first = await open()
    const second = await open()
    await turn(first.id, first.given)
    await turn(second.id, second.given)
    await wait(60_000)
    writeTerminal(first.id, '/clear\r')
    await wait(2000)
    writeTerminal(first.id, 'Something else\r')
    says(NEXT)
    applyHookState(first.id, 'working')
    await wait(12_000)
    await turn(second.id, second.given)
    expect(known(second.id)).toBe(second.given)
    says(NEXT)
    applyHookState(first.id, 'done')
    await wait(6000)
    expect([known(first.id), known(second.id)]).toEqual([NEXT, second.given])
  })

  it('does not go to a new terminal in which nothing was said yet', async () => {
    const first = await open()
    await turn(first.id, first.given)
    await wait(60_000)
    writeTerminal(first.id, '/clear\r')
    const second = await createTerminal({ kind: 'claude', cwd: folder })
    says(NEXT)
    await wait(30_000)
    expect([known(first.id), known(second.id)]).toEqual([first.given, undefined])
    await turn(first.id, NEXT)
    expect([known(first.id), known(second.id)]).toEqual([NEXT, undefined])
  })

  it('is found also when nothing was said before it', async () => {
    const pane = await open()
    await turn(pane.id, NEXT, '/clear')
    expect(known(pane.id)).toBe(NEXT)
  })
})

describe('after a restart of the app', () => {
  it('saves the id until the conversation has begun', async () => {
    const pane = await open()
    await wait(1500)
    expect(h.files.get('sessions')).toMatchObject([{ id: pane.id, conversation: pane.given }])
    await turn(pane.id, pane.given)
    await wait(1500)
    expect(h.files.get('sessions')).toMatchObject([{ id: pane.id, agentSession: pane.given }])
    expect(h.files.get('sessions')).not.toMatchObject([{ conversation: pane.given }])
  })

  it('resumes a conversation that began just before the app was closed', async () => {
    saved(NEXT)
    says(NEXT)
    await restoreSessions()
    await wait(4000)
    expect(h.written[0]).toContain(`--resume ${NEXT}`)
  })

  it('does not resume one in which nothing was said', async () => {
    saved(NEXT)
    await restoreSessions()
    await wait(4000)
    expect(h.written[0]).toBe('')
    expect(getTerminal('pane-1')?.kind).toBe('shell')
  })

  it('leaves its conversation to a pane that tmux kept alive', async () => {
    h.tmux = true
    h.kept = tmuxAttach('pane-1', folder).find((arg) => arg.includes('pane-1')) ?? ''
    h.files.set('settings', { ...getSettings(), keepSessions: true })
    saved('', { conversation: undefined, agentSession: NEXT })
    await restoreSessions()
    await wait(4000)
    expect(h.written[0]).toBe('')
    expect(getTerminal('pane-1')).toMatchObject({ kind: 'claude', agentSession: NEXT })
  })
})

it('leaves no terminal behind', () => {
  killAll()
  expect(listTerminals()).toEqual([])
})
