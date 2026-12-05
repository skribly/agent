/*
 * Tests for the Herdr panel service. The command runner is a fake that returns JSON recorded from the read-only
 * list commands of Herdr 0.9.5, so no real Herdr is called: the three answers become workspaces with their agents,
 * "not installed" and "not running" are statuses (and no list command runs then), failures surface their message,
 * and focus and prompt build the exact commands and refuse unsafe input.
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildWorkspaces,
  herdrFocus,
  herdrPrompt,
  herdrSnapshot,
  herdrState,
  setHerdrDeps
} from '../src/main/services/herdr'

const WORKSPACES =
  '{"id":"cli:workspace:list","result":{"type":"workspace_list","workspaces":[{"active_tab_id":"w1:t1","agent_status":"blocked","focused":true,"label":"GitHub","number":1,"pane_count":1,"tab_count":1,"workspace_id":"w1"},{"active_tab_id":"w2:t1","agent_status":"unknown","focused":false,"label":"Skribly night","number":2,"pane_count":5,"tab_count":1,"workspace_id":"w2"}]}}'
const AGENTS =
  '{"id":"cli:agent:list","result":{"agents":[{"agent":"claude","agent_status":"blocked","cwd":"/work/GitHub","focused":true,"name":"claude","pane_id":"w1:p1","tab_id":"w1:t1","workspace_id":"w1"},{"agent":"codex","agent_status":"working","cwd":"/work/skribly","focused":false,"pane_id":"w2:p2","tab_id":"w2:t1","workspace_id":"w2"},{"agent":"copilot","agent_status":"done","cwd":"/work/skribly","focused":false,"name":"","pane_id":"w2:p4","workspace_id":"w2"}],"type":"agent_list"}}'
const PANES =
  '{"id":"cli:pane:list","result":{"panes":[{"agent_status":"unknown","label":"repos","pane_id":"w2:p1","workspace_id":"w2"},{"agent":"codex","agent_status":"working","label":"codex: docs","pane_id":"w2:p2","workspace_id":"w2"}],"type":"pane_list"}}'
const RUNNING = '{"status":"running","running":true,"version":"0.9.5","protocol":22}'

type Call = string[]
const fake = (answers: Record<string, { code?: number; stdout?: string; stderr?: string }>, calls: Call[] = []) => {
  setHerdrDeps({
    find: () => '/bin/herdr',
    run: async (_file, args) => {
      calls.push(args)
      const a = answers[args.slice(0, 2).join(' ')] ?? { code: 1, stderr: 'unexpected command' }
      return { code: a.code ?? 0, stdout: a.stdout ?? '', stderr: a.stderr ?? '' }
    }
  })
  return calls
}
const ok = {
  'status server': { stdout: RUNNING },
  'workspace list': { stdout: WORKSPACES },
  'agent list': { stdout: AGENTS },
  'pane list': { stdout: PANES }
}

afterEach(() => setHerdrDeps())

const probeStatus = async (probe: { code?: number; stdout?: string; stderr?: string }) => {
  const calls = fake({ 'status server': probe })
  return { status: (await herdrSnapshot()).status, calls: calls.length }
}

describe('herdr list parsing', () => {
  it('groups agents under their workspace with states', () => {
    const ws = buildWorkspaces(WORKSPACES, AGENTS, PANES)
    expect(ws.map((w) => [w.id, w.label, w.agents.length])).toEqual([
      ['w1', 'GitHub', 1],
      ['w2', 'Skribly night', 2]
    ])
    expect(ws[0].agents[0]).toMatchObject({
      paneId: 'w1:p1',
      name: 'claude',
      kind: 'claude',
      state: 'blocked',
      focused: true
    })
    expect(ws[1].agents.map((a) => a.state)).toEqual(['working', 'done'])
  })

  it('names an unnamed agent from its pane label, then its kind', () => {
    const ws = buildWorkspaces(WORKSPACES, AGENTS, PANES)
    expect(ws[1].agents.map((a) => a.name)).toEqual(['codex: docs', 'copilot'])
  })

  it('rolls an unknown workspace state up from its agents, blocked first', () => {
    const ws = buildWorkspaces(WORKSPACES, AGENTS, PANES)
    expect(ws[1].state).toBe('done')
    expect(ws[0].state).toBe('blocked')
  })

  it('keeps an agent whose workspace is not listed and maps unknown states', () => {
    const agents =
      '{"result":{"agents":[{"agent":"claude","agent_status":"sleeping","pane_id":"w9:p1","workspace_id":"w9"}]}}'
    const ws = buildWorkspaces('{"result":{"workspaces":[]}}', agents, '{"result":{"panes":[]}}')
    expect(ws).toHaveLength(1)
    expect(ws[0].agents[0].state).toBe('unknown')
    expect(herdrState('idle')).toBe('idle')
    expect(herdrState(7)).toBe('unknown')
  })

  it('rejects an answer that is not Herdr JSON', () => {
    expect(() => buildWorkspaces('nope', AGENTS, PANES)).toThrow('nie da się odczytać')
    expect(() => buildWorkspaces(WORKSPACES, '{"id":"x"}', PANES)).toThrow('nie da się odczytać')
  })
})

describe('herdrSnapshot', () => {
  it('reads the server, then the three lists, and nothing else', async () => {
    const calls = fake(ok)
    const snap = await herdrSnapshot()
    expect(snap.status).toBe('ready')
    expect(snap.version).toBe('0.9.5')
    expect(snap.workspaces).toHaveLength(2)
    expect(calls.map((c) => c.join(' ')).toSorted()).toEqual([
      'agent list',
      'pane list',
      'status server --json',
      'workspace list'
    ])
  })

  it('reports a missing binary without running anything', async () => {
    const calls: Call[] = []
    setHerdrDeps({ find: () => undefined, run: async (_f, a) => (calls.push(a), { code: 0, stdout: '', stderr: '' }) })
    expect(await herdrSnapshot()).toEqual({ status: 'missing', workspaces: [] })
    expect(calls).toEqual([])
  })

  it('reports a stopped server and never lists', async () => {
    const results = [
      await probeStatus({ stdout: '{"status":"not_running","running":false}' }),
      await probeStatus({ code: 1, stderr: 'server is not running' }),
      await probeStatus({ stdout: 'garbage' })
    ]
    expect(results).toEqual(Array.from({ length: 3 }, () => ({ status: 'stopped', calls: 1 })))
  })

  it('turns a list failure into an error with the message from Herdr', async () => {
    fake({ ...ok, 'agent list': { code: 1, stderr: '{"error":{"message":"agent list broke"}}' } })
    await expect(herdrSnapshot()).rejects.toThrow('agent list broke')
  })
})

describe('herdr actions', () => {
  it('focuses a workspace and an agent', async () => {
    const calls = fake({ 'workspace focus': {}, 'agent focus': {} })
    await herdrFocus('workspace', 'w2')
    await herdrFocus('agent', 'w2:p2')
    expect(calls).toEqual([
      ['workspace', 'focus', 'w2'],
      ['agent', 'focus', 'w2:p2']
    ])
  })

  it('sends a trimmed prompt to one pane', async () => {
    const calls = fake({ 'agent prompt': {} })
    await herdrPrompt('w1:p1', '  run the tests  ')
    expect(calls).toEqual([['agent', 'prompt', 'w1:p1', 'run the tests']])
  })

  it('refuses unsafe ids and empty, dash-leading or oversized prompts', async () => {
    const calls = fake({})
    await expect(herdrFocus('agent', '--takeover')).rejects.toThrow('Nieprawidłowy identyfikator Herdr')
    await expect(herdrFocus('agent', 'a b')).rejects.toThrow('Nieprawidłowy identyfikator Herdr')
    await expect(herdrPrompt('w1:p1', '   ')).rejects.toThrow('Wpisz polecenie')
    await expect(herdrPrompt('w1:p1', '--help')).rejects.toThrow('nie może zaczynać się od myślnika')
    await expect(herdrPrompt('w1:p1', 'x'.repeat(8001))).rejects.toThrow('jest za długie')
    expect(calls).toEqual([])
  })

  it('surfaces the refusal of a blocked agent', async () => {
    fake({ 'agent prompt': { code: 1, stderr: '{"error":{"message":"agent_blocked"}}' } })
    await expect(herdrPrompt('w1:p1', 'go')).rejects.toThrow('agent_blocked')
  })
})
