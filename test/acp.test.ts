/*
 * Tests the ACP v1 stdio client (W3-A-T15) against the real-wire fake agent fixture and the ACP Registry loader
 * (W3-A-T16) against the recorded official registry fixture.
 */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { startAcpSession, type AcpSessionUpdateNotification } from '../src/main/services/acp/client'
import {
  ACP_REGISTRY_URL,
  fetchAcpRegistry,
  parseAcpRegistry,
  RECORDED_ACP_REGISTRY_FIXTURE
} from '../src/main/services/acp/registry'

const fixture = path.resolve(process.cwd(), 'test/fixtures/acp-agent.mjs')

describe('ACP v1 stdio client (W3-A-T15)', () => {
  it('completes initialize, session/new, session/update, and session/prompt with stopReason', async () => {
    const updates: AcpSessionUpdateNotification[] = []
    const { client, sessionId } = await startAcpSession({
      command: process.execPath,
      args: [fixture],
      cwd: process.cwd()
    })
    client.on('update', (u: AcpSessionUpdateNotification) => updates.push(u))

    try {
      expect(sessionId).toBe('acp-sess-1')
      const result = await client.prompt('hello acp')
      expect(result).toEqual({ stopReason: 'end_turn' })
      expect(updates.map((u) => u.update.sessionUpdate)).toEqual(['plan', 'tool_call', 'agent_message_chunk'])
    } finally {
      await client.close()
    }
  })

  it('handles session/request_permission with selected optionId and cancelled outcomes', async () => {
    const { client: approving } = await startAcpSession({
      command: process.execPath,
      args: [fixture],
      cwd: process.cwd(),
      onPermission: (req) => ({
        outcome: { outcome: 'selected', optionId: req.options[0]?.optionId ?? 'allow-once' }
      })
    })
    try {
      const res = await approving.prompt('please ask-permission')
      expect(res).toEqual({ stopReason: 'end_turn' })
    } finally {
      await approving.close()
    }

    const { client: cancelling } = await startAcpSession({
      command: process.execPath,
      args: [fixture],
      cwd: process.cwd()
    })
    try {
      const res = await cancelling.prompt('please ask-permission')
      expect(res).toEqual({ stopReason: 'cancelled' })
    } finally {
      await cancelling.close()
    }
  })
})

describe('ACP registry loader (W3-A-T16)', () => {
  it('parses the recorded official registry fixture with read-only install text only', async () => {
    expect(ACP_REGISTRY_URL).toBe('https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json')
    const parsed = parseAcpRegistry(RECORDED_ACP_REGISTRY_FIXTURE)
    expect(parsed).toEqual([
      {
        id: 'claude-acp',
        name: 'Claude Code (ACP)',
        version: '0.1.0',
        description: 'Claude Code exposed over Agent Client Protocol v1',
        repository: 'https://github.com/zed-industries/claude-code-acp',
        installCommandText: 'npx @zed-industries/claude-code-acp'
      }
    ])

    const fetched = await fetchAcpRegistry(
      async () => new Response(JSON.stringify(RECORDED_ACP_REGISTRY_FIXTURE), { status: 200 })
    )
    expect(fetched).toEqual(parsed)
  })
})
