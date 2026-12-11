/*
 * Integration tests for the ACP stdio client (W3-A-T15) against test/fixtures/acp-agent.mjs
 * and unit tests for the ACP Registry client (W3-A-T16) against a recorded registry payload.
 */
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { startAcpSession, type AcpPermissionRequest, type AcpSessionEvent } from '../src/main/services/acp/client'
import { fetchAcpRegistry, prepareAcpInstall, type RegistryFetcher } from '../src/main/services/acp/registry'

const FAKE_AGENT = path.resolve(__dirname, 'fixtures/acp-agent.mjs')

const RECORDED_REGISTRY = JSON.stringify({
  agents: [
    {
      id: 'codex-acp',
      name: 'Codex ACP',
      source: 'https://github.com/openai/codex',
      command: 'codex',
      args: ['--acp'],
      installScript: 'npm install -g @openai/codex'
    }
  ]
})

describe('ACP stdio client (W3-A-T15)', () => {
  it('starts a session, routes permission requests to approval queue, and transitions to finished', async () => {
    const events: AcpSessionEvent[] = []
    const approvals: AcpPermissionRequest[] = []

    const session = await startAcpSession({
      command: process.execPath,
      args: [FAKE_AGENT],
      cwd: process.cwd(),
      onEvent: (ev) => events.push(ev),
      onPermissionRequest: async (req) => {
        approvals.push(req)
        return 'allow' as const
      }
    })

    expect(session.sessionId).toBe('fake-acp-1')
    expect(session.state()).toBe('started')

    await session.prompt('Run unit tests')
    expect(session.state()).toBe('finished')
    expect(approvals).toHaveLength(1)
    expect(approvals[0]).toMatchObject({
      sessionId: 'fake-acp-1',
      tool: 'run_tests',
      reason: 'Execute unit test suite'
    })
    expect(events.some((e) => e.type === 'state' && e.state === 'waiting')).toBe(true)
    expect(events.some((e) => e.type === 'plan')).toBe(true)
    expect(events.some((e) => e.type === 'tool_call' && e.name === 'run_tests')).toBe(true)
    expect(events.some((e) => e.type === 'message' && e.text.includes('Permission allow'))).toBe(true)
    expect(events.some((e) => e.type === 'state' && e.state === 'finished')).toBe(true)

    await session.close()
  })
})

describe('ACP Registry client (W3-A-T16)', () => {
  it('loads recorded registry entries and refuses installation without confirmation and preview', async () => {
    const fetcher = vi.fn<RegistryFetcher>(
      async () => new Response(RECORDED_REGISTRY, { status: 200, headers: { 'content-type': 'application/json' } })
    )
    const agents = await fetchAcpRegistry('https://registry.agentclientprotocol.com/agents.json', fetcher)
    expect(agents).toHaveLength(1)
    expect(agents[0]).toMatchObject({
      id: 'codex-acp',
      source: 'https://github.com/openai/codex'
    })

    const blocked = prepareAcpInstall(agents[0], false)
    expect(blocked.allowed).toBe(false)
    expect(blocked.preview).toBe('npm install -g @openai/codex')

    const approved = prepareAcpInstall(agents[0], true)
    expect(approved.allowed).toBe(true)
    expect(approved.preview).toBe('npm install -g @openai/codex')
  })
})
