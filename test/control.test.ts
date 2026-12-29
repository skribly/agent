/*
 * This test file verifies control state, pane and agent methods, HTTP authorization, CLI behavior, and MCP calls.
 * It protects the local control server and its compatibility interfaces.
 *
 * The control API runs without Electron: pty, projects, worktrees and the visual check are replaced by simple stubs.
 * Without the CLI variables it looks for the file in the home folder; the app keeps the old file while that folder exists.
 */

import { execFile } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { TerminalInfo } from '@shared/types'
import type * as OsModule from 'node:os'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-control-'))
vi.mock('node:os', async (orig) => {
  const real = (await orig()) as typeof OsModule
  return { ...real, default: { ...real, homedir: () => home }, homedir: () => home }
})
vi.mock('electron', () => import('./helpers/electron'))

const term = (over: Partial<TerminalInfo>): TerminalInfo => ({
  id: 'x',
  kind: 'shell',
  title: 't',
  cwd: '/repo',
  status: 'idle',
  startedAt: '',
  seen: true,
  ...over
})
const panes: TerminalInfo[] = [
  term({ id: 'aaaa1111-0000', kind: 'claude', agent: 'claude', name: 'reviewer', status: 'working', projectId: 'p1' }),
  term({
    id: 'bbbb2222-0000',
    kind: 'codex',
    agent: 'codex',
    name: 'impl',
    status: 'blocked',
    cwd: '/wt/feature',
    projectId: 'p1',
    worktree: 'feature'
  }),
  term({ id: 'aaaa3333-0000', kind: 'shell', status: 'idle', projectId: 'p1' })
]
const events = new EventEmitter()
const sent: Array<[string, string]> = []

vi.mock('../src/main/services/pty', () => ({
  terminalEvents: events,
  listTerminals: () => panes.map((p) => ({ ...p })),
  getTerminal: (id: string) => panes.find((p) => p.id === id),
  readTerminal: (id: string) => `screen of ${id}\nAll tests passed`,
  outputMark: () => 0,
  outputSince: () => '',
  sendText: (id: string, text: string) => sent.push([id, text]),
  writeTerminal: (id: string, text: string) => sent.push([id, text]),
  killTerminal: vi.fn<(...args: unknown[]) => unknown>(),
  setTerminalName: vi.fn<(...args: unknown[]) => unknown>(),
  explainTerminal: (id: string) => ({ id, status: 'idle', source: 'none', screen: [] }),
  createTerminal: vi.fn<(o: { kind: string; cwd: string; name?: string }) => Promise<TerminalInfo>>(async (o) =>
    term({ id: 'new-0000', kind: o.kind as TerminalInfo['kind'], cwd: o.cwd, name: o.name, status: 'starting' })
  )
}))
const shared = vi.hoisted(() => ({ config: {} as Record<string, unknown>, more: [] as Record<string, unknown>[] }))
vi.mock('../src/main/services/projects', () => ({
  listProjects: () => [
    { id: 'p1', name: 'App', path: '/repo', color: '', addedAt: '', config: shared.config },
    ...shared.more
  ]
}))
vi.mock('../src/main/services/audits/visual', () => ({
  visualCheck: vi.fn<(input: { urls: string[]; widths?: number[]; mode: string }) => Promise<unknown[]>>(
    async (input) =>
      input.urls.flatMap((url) =>
        (input.widths ?? [390]).map((width) =>
          input.mode === 'baseline'
            ? { url, width, status: 'baseline' }
            : {
                url,
                width,
                status: width === 390 ? 'changed' : 'passed',
                diff: { ratio: width === 390 ? 0.02 : 0, areas: width === 390 ? [{}] : [] }
              }
        )
      )
  )
}))
vi.mock('../src/main/services/worktrees', () => ({
  worktreeList: async () => [
    { path: '/repo', branch: 'main', head: '', main: true },
    { path: '/wt/feature', branch: 'feature', head: '', main: false }
  ],
  worktreeCreate: vi.fn<(o: { branch: string }) => Promise<object>>(async (o) => ({
    path: `/wt/${o.branch}`,
    branch: o.branch,
    head: '',
    main: false
  })),
  worktreeRemove: vi.fn<(...args: unknown[]) => unknown>()
}))
vi.mock('../src/main/services/settings', () => ({
  getSettings: () => ({ controlApi: true, customAgents: [{ id: 'my', name: 'Mój', command: 'my-agent' }] })
}))
vi.mock('../src/main/services/cli-shim', () => ({
  cliInstalled: () => false,
  cliScript: () => '/x/skribly.mjs',
  refreshUserShim: () => undefined,
  userShimPath: () => '/x/skribly'
}))

const control = await import('../src/main/services/control')

describe('cele i stan zbiorczy', () => {
  it('id, prefiks id, nazwa i current', () => {
    expect(control.resolveTarget('reviewer', {}).id).toBe('aaaa1111-0000')
    expect(control.resolveTarget('bbbb', {}).name).toBe('impl')
    expect(control.resolveTarget('current', { caller: 'aaaa3333-0000' }).kind).toBe('shell')
    expect(() => control.resolveTarget('aaaa', {})).toThrow(/kilku/)
    expect(() => control.resolveTarget('current', {})).toThrow(/SKRIBLY_TERMINAL/)
    expect(() => control.resolveTarget('nikt', {})).toThrow(/Nie ma panelu/)
  })

  it('najpierw to, co wymaga człowieka', () => {
    expect(control.rollup(['idle', 'working', 'blocked'])).toBe('blocked')
    expect(control.rollup(['idle', 'done', 'working'])).toBe('done')
    expect(control.rollup([])).toBeUndefined()
  })
})

const workspaceNames = async () =>
  ((await control.callMethod('workspace.list')) as Array<{ name: string }>).map((w) => w.name)

describe('metody', () => {
  it('workspace.list przypisuje panele do worktree', async () => {
    const [ws] = (await control.callMethod('workspace.list')) as Array<{
      state: string
      worktrees: Array<{ branch: string; state: string; panes: unknown[] }>
    }>
    expect(ws.state).toBe('blocked')
    expect(ws.worktrees.map((w) => [w.branch, w.state, w.panes.length])).toEqual([
      ['main', 'working', 2],
      ['feature', 'blocked', 1]
    ])
  })

  it('workspace.list leaves out an archived project until one of its panes is open', async () => {
    shared.more = [{ id: 'p2', name: 'Old', path: '/old', color: '', addedAt: '', config: {}, archived: true }]
    try {
      expect(await workspaceNames()).toEqual(['App'])
      await expect(control.callMethod('agent.start', { kind: 'claude', project: 'None' })).rejects.toThrow(
        /Dostępne: App\./
      )
      panes.push(term({ id: 'cccc4444-0000', cwd: '/old/sub', projectId: 'p2' }))
      expect(await workspaceNames()).toEqual(['App', 'Old'])
    } finally {
      shared.more = []
      panes.splice(3)
    }
  })

  it('agent.start z worktree i własnym agentem', async () => {
    const pty = await import('../src/main/services/pty')
    await control.callMethod('agent.start', { name: 'impl2', kind: 'claude', project: 'App', worktree: 'feat/x' })
    expect(vi.mocked(pty.createTerminal).mock.calls.at(-1)?.[0]).toMatchObject({
      kind: 'claude',
      cwd: '/wt/feat/x',
      worktree: 'feat/x',
      projectId: 'p1',
      name: 'impl2'
    })
    await control.callMethod('agent.start', { kind: 'Mój', cwd: '/repo' })
    expect(vi.mocked(pty.createTerminal).mock.calls.at(-1)?.[0]).toMatchObject({ kind: 'custom:my' })
    await expect(control.callMethod('agent.start', { kind: 'nieznany', cwd: '/repo' })).rejects.toThrow(
      /Nieznany rodzaj/
    )
  })

  it('agent.wait zwraca od razu, gdy stan już jest, i czeka na zmianę', async () => {
    expect(await control.callMethod('agent.wait', { target: 'impl', until: 'blocked' })).toEqual({
      id: 'bbbb2222-0000',
      status: 'blocked'
    })
    const waiting = control.callMethod('agent.wait', { target: 'reviewer', until: 'done', timeout: 5 })
    panes[0].status = 'done'
    events.emit('status', panes[0])
    expect(await waiting).toEqual({ id: 'aaaa1111-0000', status: 'done' })
    await expect(control.callMethod('agent.wait', { target: 'impl', until: 'idle', timeout: 0.2 })).rejects.toThrow(
      /Przekroczono czas/
    )
  })

  it('pane.wait-output i agent.prompt', async () => {
    expect(
      await control.callMethod('pane.wait-output', { target: 'impl', regex: 'tests (passed|failed)', timeout: 1 })
    ).toMatchObject({ matched: true, match: 'tests passed', groups: ['passed'] })
    expect(await control.callMethod('agent.prompt', { target: 'reviewer', text: 'hej' })).toEqual({
      sent: true,
      id: 'aaaa1111-0000'
    })
    expect(sent.at(-1)).toEqual(['aaaa1111-0000', 'hej'])
  })

  it('visual.check: zapisane strony, tryb, tolerancja i raport', async () => {
    const visual = await import('../src/main/services/audits/visual')
    await expect(control.callMethod('visual.check', { project: 'App' })).rejects.toThrow(/nie ma stron/)
    shared.config.devUrl = 'http://localhost:5173'
    await expect(control.callMethod('visual.check', { project: 'App', mode: 'later' })).rejects.toThrow(
      /compare or baseline/
    )
    await expect(control.callMethod('visual.check', { project: 'App', tolerance: 2 })).rejects.toThrow(/0 to 1/)
    const fromDev = (await control.callMethod('visual.check', { project: 'App', mode: 'baseline' })) as {
      passed: boolean
    }
    expect(fromDev.passed).toBe(true)
    expect(vi.mocked(visual.visualCheck).mock.calls.at(-1)?.[0]).toMatchObject({
      projectId: 'p1',
      urls: ['http://localhost:5173'],
      widths: undefined,
      mode: 'baseline'
    })
    shared.config.visualPages = ['https://a.test/']
    shared.config.visualWidths = [390, 900]
    const report = (await control.callMethod('visual.check', { project: 'App', tolerance: 0.01 })) as {
      project: string
      passed: boolean
      counts: Record<string, number>
    }
    expect(report).toMatchObject({ project: 'App', mode: 'compare', passed: false, counts: { changed: 1, passed: 1 } })
    expect(vi.mocked(visual.visualCheck).mock.calls.at(-1)?.[0]).toMatchObject({
      urls: ['https://a.test/'],
      widths: [390, 900],
      ratioTolerance: 0.01
    })
  })

  it('nieznana metoda', async () => {
    await expect(control.callMethod('nope')).rejects.toThrow(/Nieznana metoda/)
    await Promise.all(
      ['valueOf', 'constructor', 'toString', '__proto__'].map((inherited) =>
        expect(control.callMethod(inherited)).rejects.toThrow(/Nieznana metoda/)
      )
    )
  })
})

const cli = (args: string[], env: Record<string, string> = {}) =>
  new Promise<{ code: number; out: string; err: string }>((resolve) => {
    execFile(
      process.execPath,
      [path.resolve('resources/cli/skribly.mjs'), ...args],
      { env: { ...process.env, SKRIBLY_CONTROL: control.controlFile(), ...env } },
      (error, out, err) => resolve({ code: error ? Number(error.code) : 0, out, err })
    )
  })

describe('serwer HTTP i polecenie skribly', () => {
  beforeAll(async () => {
    await control.startControl()
  })
  afterAll(() => {
    control.stopControl()
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('plik control.json tylko dla właściciela', () => {
    const file = control.controlFile()
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    expect(data.port).toBeGreaterThan(0)
    expect(data.token).toHaveLength(64)
    expect(process.platform === 'win32' || (fs.statSync(file).mode & 0o777) === 0o600).toBe(true)
  })

  it('odrzuca brak tokenu', async () => {
    const { port } = JSON.parse(fs.readFileSync(control.controlFile(), 'utf8'))
    const res = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', body: '{}' })
    expect(res.status).toBe(401)
  })

  it('CLI: agent list, current, read --text, kod 124 przy przekroczeniu czasu', async () => {
    const list = await cli(['agent', 'list'])
    expect(list.code).toBe(0)
    expect(JSON.parse(list.out).map((a: TerminalInfo) => a.name)).toContain('reviewer')
    const read = await cli(['agent', 'read', 'current', '--text'], { SKRIBLY_TERMINAL: 'bbbb2222-0000' })
    expect(read.out).toContain('screen of bbbb2222-0000')
    const timeout = await cli(['agent', 'wait', 'impl', '--until', 'exited', '--timeout', '0.3'])
    expect(timeout.code).toBe(124)
  })

  it('CLI: visual check prints the report and exits with 3 when it did not pass', async () => {
    shared.config.visualPages = ['https://a.test/']
    shared.config.visualWidths = [390, 900]
    const failed = await cli(['visual', 'check', '--project', 'App'])
    expect(failed.code).toBe(3)
    expect(JSON.parse(failed.out)).toMatchObject({ passed: false, counts: { changed: 1 } })
    shared.config.visualWidths = [900]
    const passed = await cli(['visual', 'check', '--project', 'App'])
    expect(passed.code).toBe(0)
  })

  it('dawne nazwy: SKRYBA_CONTROL, SKRYBA_TERMINAL, nagłówki starego CLI i ~/.skryba/control.json', async () => {
    const read = await cli(['agent', 'read', 'current', '--text'], {
      SKRIBLY_CONTROL: '',
      SKRYBA_CONTROL: control.controlFile(),
      SKRIBLY_TERMINAL: '',
      SKRYBA_TERMINAL: 'bbbb2222-0000'
    })
    expect(read.out).toContain('screen of bbbb2222-0000')

    const { port, token } = JSON.parse(fs.readFileSync(control.controlFile(), 'utf8'))
    const res = await fetch(`http://127.0.0.1:${port}/`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'X-Skribly-Terminal': 'bbbb2222-0000' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'agent.read', params: { target: 'current' } })
    })
    expect(JSON.stringify(await res.json())).toContain('screen of bbbb2222-0000')

    control.stopControl()
    fs.mkdirSync(path.join(home, '.skryba'), { recursive: true })
    await control.startControl()
    const legacy = path.join(home, '.skryba', 'control.json')
    expect(JSON.parse(fs.readFileSync(legacy, 'utf8')).token).toBe(
      JSON.parse(fs.readFileSync(control.controlFile(), 'utf8')).token
    )
    fs.rmSync(control.controlFile())
    const list = await cli(['agent', 'list'], {
      HOME: home,
      USERPROFILE: home,
      SKRIBLY_CONTROL: '',
      SKRYBA_CONTROL: ''
    })
    fs.copyFileSync(legacy, control.controlFile())
    expect(list.code).toBe(0)
  })

  it('MCP: initialize, tools/list, tools/call', async () => {
    const { spawn } = await import('node:child_process')
    const child = spawn(process.execPath, [path.resolve('resources/cli/skribly.mjs'), 'mcp'], {
      env: { ...process.env, SKRIBLY_CONTROL: control.controlFile() }
    })
    const lines: Array<{ id: number; result?: { tools?: unknown[]; content?: Array<{ text: string }> } }> = []
    child.stdout.setEncoding('utf8')
    let pending = ''
    child.stdout.on('data', (d: string) => {
      pending += d
      const parts = pending.split('\n')
      pending = parts.pop() || ''
      for (const p of parts) if (p.trim()) lines.push(JSON.parse(p))
    })
    const send = (msg: object) => child.stdin.write(JSON.stringify(msg) + '\n')
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } }
    })
    send({ jsonrpc: '2.0', method: 'notifications/initialized' })
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'skribly_list_agents', arguments: {} } })
    send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'skryba_list_agents', arguments: {} } })
    await vi.waitFor(() => expect(lines.length).toBe(4), { timeout: 5000 })
    child.kill()
    expect(lines[3].result?.content?.[0].text).toContain('reviewer')
    expect(lines[1].result?.tools?.length).toBeGreaterThan(10)
    expect(lines[2].result?.content?.[0].text).toContain('reviewer')
  })
})
