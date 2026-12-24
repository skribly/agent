/*
 * Automatic updates of agent CLIs: only with the setting on, never while the agent is in use, for npm agents only when
 * npm owns the package, one try per version, and an announcement that tells whether the version changed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentCliUpdate } from '../src/shared/cli-update'
import type * as Service from '../src/main/services/cli-auto-update'

const state = vi.hoisted(() => ({
  on: true,
  offline: false,
  updates: {} as Record<string, AgentCliUpdate>,
  version: '2.0.0' as string | undefined,
  code: 0,
  owned: true,
  headless: 0,
  terminals: [] as Array<{ agent?: string; kind: string; status: string }>,
  runs: [] as string[],
  events: [] as unknown[]
}))

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))
vi.mock('../src/main/bus', () => ({ emit: (_channel: string, payload: unknown) => state.events.push(payload) }))
vi.mock('../src/main/env', () => ({
  which: (name: string) => `/bin/${name}`,
  run: async (file: string, args: string[]) => {
    state.runs.push([file, ...args].join(' '))
    if (args[0] !== 'ls') return { code: state.code, stdout: '', stderr: '' }
    const pkg = args.at(-1) as string
    return { code: 0, stdout: JSON.stringify({ dependencies: state.owned ? { [pkg]: {} } : {} }), stderr: '' }
  }
}))
vi.mock('../src/main/services/agents', () => ({
  agentSpec: (id: string) => ({ name: id }),
  detectAgents: async () => Object.keys(state.updates).map((id) => ({ id, version: state.version }))
}))
vi.mock('../src/main/services/cli-update', () => ({
  agentCliUpdates: async () => state.updates,
  clearCliUpdateCache: () => undefined
}))
vi.mock('../src/main/services/headless', () => ({ headlessRuns: () => state.headless }))
vi.mock('../src/main/services/network', () => ({ guard: () => undefined, isNetworkSwitchOn: () => state.offline }))
vi.mock('../src/main/services/pty', () => ({ listTerminals: () => state.terminals }))
vi.mock('../src/main/services/settings', () => ({
  getSettings: () => ({ autoUpdateAgents: state.on }),
  onSettingsChange: () => () => undefined
}))

const claude = { current: '1.0.0', latest: '2.0.0', command: 'claude update' }
const codex = { current: '1.0.0', latest: '2.0.0', command: 'npm install -g @openai/codex' }

describe('updateAgentClis', () => {
  let svc: typeof Service
  beforeEach(async () => {
    vi.resetModules()
    Object.assign(state, { on: true, offline: false, updates: { claude }, version: '2.0.0', code: 0, owned: true })
    Object.assign(state, { headless: 0, terminals: [], runs: [], events: [] })
    svc = await import('../src/main/services/cli-auto-update')
  })

  it('runs the update command and announces the new version', async () => {
    await svc.updateAgentClis()
    expect(state.runs).toEqual(['/bin/claude update'])
    expect(state.events).toEqual([{ id: 'claude', name: 'claude', ok: true, version: '2.0.0' }])
  })

  it('does nothing with the setting off or without network', async () => {
    state.on = false
    await svc.updateAgentClis()
    Object.assign(state, { on: true, offline: true })
    await svc.updateAgentClis()
    expect(state.runs).toEqual([])
  })

  it('waits while the agent is in use', async () => {
    state.terminals = [{ kind: 'shell', agent: 'claude', status: 'idle' }]
    await svc.updateAgentClis()
    Object.assign(state, { terminals: [], headless: 1 })
    await svc.updateAgentClis()
    expect(state.runs).toEqual([])
    Object.assign(state, { headless: 0, terminals: [{ kind: 'claude', agent: 'claude', status: 'exited' }] })
    await svc.updateAgentClis()
    expect(state.runs).toEqual(['/bin/claude update'])
  })

  it('updates an npm agent only when npm owns the package', async () => {
    Object.assign(state, { updates: { codex }, owned: false })
    await svc.updateAgentClis()
    expect(state.runs).toEqual(['/bin/npm ls -g --depth=0 --json @openai/codex'])
    Object.assign(state, { owned: true, runs: [] })
    await svc.updateAgentClis()
    expect(state.runs.at(-1)).toBe('/bin/npm install -g @openai/codex')
  })

  it('says when the version did not change and does not try that version again', async () => {
    state.version = '1.0.0'
    await svc.updateAgentClis()
    await svc.updateAgentClis()
    expect(state.runs).toHaveLength(1)
    expect(state.events).toEqual([{ id: 'claude', name: 'claude', ok: false, version: '1.0.0' }])
    state.updates = { claude: { ...claude, latest: '2.1.0' } }
    await svc.updateAgentClis()
    expect(state.runs).toHaveLength(2)
  })
})
