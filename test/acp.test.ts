/*
 * Tests the ACP v1 stdio client (W3-A-T15) against the real-wire fake agent fixture (including an unknown agent
 * request answered with -32601, a string request id, stderr lines and a command that does not exist) and the ACP
 * Registry loader (W3-A-T16) against a trimmed copy of the real registry recorded on 2026-12-12, and its refusal of
 * shell metacharacters and runner options in the copy-paste install text.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { startAcpSession, type AcpSessionUpdateNotification } from '../src/main/services/acp/client'
import { acpRegistryEntries } from '../src/main/services/acp/registry'
import { ACP_REGISTRY_URL, fetchAcpRegistry, parseAcpRegistry } from '../src/main/services/acp/registry'

const fixture = path.resolve(process.cwd(), 'test/fixtures/acp-agent.mjs')
const recordedRegistry = JSON.parse(
  readFileSync(path.resolve(process.cwd(), 'test/fixtures/acp-registry-2026-12-12.json'), 'utf8')
) as unknown
let seq = 0
const entry = (distribution: unknown) => ({ id: `x${++seq}`, name: 'X', distribution })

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

describe('ACP client failure handling (W3-A-T15)', () => {
  it('answers an unknown agent request with -32601 and accepts string ids', async () => {
    const stderr: string[] = []
    const { client } = await startAcpSession({ command: process.execPath, args: [fixture], cwd: process.cwd() })
    client.on('stderr', (line: string) => stderr.push(line))
    try {
      expect(await client.prompt('please ask-fs')).toEqual({ stopReason: 'end_turn' })
      expect(await client.prompt('please ask-permission-string')).toEqual({ stopReason: 'cancelled' })
      await vi.waitFor(() => expect(stderr).toContain('fake agent: fs answered -32601'))
    } finally {
      await client.close()
    }
  })

  it('rejects instead of crashing when the command does not exist', async () => {
    await expect(
      startAcpSession({ command: path.join(process.cwd(), 'no-such-acp-agent'), cwd: process.cwd() })
    ).rejects.toThrow(/ACP process (failed|exited)/)
  })
})

describe('ACP registry loader (W3-A-T16)', () => {
  it('parses the recorded official registry fixture with read-only install text only', async () => {
    expect(ACP_REGISTRY_URL).toBe('https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json')
    const parsed = parseAcpRegistry(recordedRegistry)
    expect(parsed.map((agent) => [agent.id, agent.installCommandText])).toEqual([
      ['codex-acp', 'npx -- @agentclientprotocol/codex-acp@2.14.0'],
      ['fast-agent', 'uvx fast-agent-acp==0.10.66 -x'],
      ['gemini', 'npx -- @google/gemini-cli@0.73.0 --acp'],
      [
        'goose',
        'binary release archive (darwin-aarch64, darwin-x86_64, linux-aarch64, linux-x86_64, linux-aarch64-musl, linux-x86_64-musl, windows-x86_64)'
      ]
    ])
    expect(parsed.every((agent) => agent.repository?.startsWith('https://'))).toBe(true)

    const fetched = await fetchAcpRegistry(async () => new Response(JSON.stringify(recordedRegistry), { status: 200 }))
    expect(fetched).toEqual(parsed)
  })

  it('shows no install text for shell metacharacters or runner options from the registry', () => {
    const parsed = parseAcpRegistry({
      agents: [
        entry({ uvx: { package: 'tool<evil' } }),
        entry({ uvx: { package: 'tool!x' } }),
        entry({ uvx: { package: '-tool' } }),
        entry({ uvx: { package: 'tool', args: ['--with', 'evil'] } }),
        entry({ uvx: { package: 'tool', args: ['--index-url=https://evil'] } }),
        entry({ npx: { package: 'pkg;rm' } }),
        entry({ npx: { package: '--call' } }),
        entry({ npx: { package: 'pkg', args: ['$(id)'] } }),
        entry({ npx: { package: 'pkg', args: ['a b'] } })
      ]
    })
    expect(parsed.map((agent) => agent.installCommandText)).toEqual(Array(9).fill(undefined))
  })

  it('puts -- before the npx package, so option-like arguments reach the agent, not npx', () => {
    const [agent] = parseAcpRegistry({
      agents: [{ id: 'x', name: 'X', distribution: { npx: { package: 'pkg@1.0.0', args: ['--call', '-c'] } } }]
    })
    expect(agent?.installCommandText).toBe('npx -- pkg@1.0.0 --call -c')
  })

  it('builds the package install command only for npx and uvx entries, from the validated package', () => {
    const parsed = parseAcpRegistry(recordedRegistry)
    expect(parsed.map((agent) => [agent.id, agent.installCommand])).toEqual([
      ['codex-acp', 'npm install -g @agentclientprotocol/codex-acp@2.14.0'],
      ['fast-agent', 'uv tool install fast-agent-acp==0.10.66'],
      ['gemini', 'npm install -g @google/gemini-cli@0.73.0'],
      ['goose', undefined]
    ])
    const hostile = parseAcpRegistry({
      agents: [
        entry({ uvx: { package: 'tool<evil' } }),
        entry({ uvx: { package: 'tool', args: ['--with', 'evil'] } }),
        entry({ npx: { package: 'pkg;rm' } }),
        entry({ npx: { package: 'pkg', args: ['$(id)'] } })
      ]
    })
    expect(hostile.map((agent) => agent.installCommand)).toEqual(Array(4).fill(undefined))
  })

  it('hands the Settings page the read-only text and the repository, never a launch spec', () => {
    const entries = acpRegistryEntries(parseAcpRegistry(recordedRegistry))
    expect(entries.map((e) => e.id)).toEqual(['codex-acp', 'fast-agent', 'gemini', 'goose'])
    expect(entries[2]).toEqual({
      id: 'gemini',
      name: 'Gemini CLI',
      version: '0.73.0',
      description: "Google's official CLI for Gemini",
      repository: 'https://github.com/google-gemini/gemini-cli',
      installCommandText: 'npx -- @google/gemini-cli@0.73.0 --acp',
      installCommand: 'npm install -g @google/gemini-cli@0.73.0'
    })
    expect(entries[3]?.installCommand).toBeUndefined()
  })
})
