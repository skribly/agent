/*
 * Tests of the per-pane MCP flags (src/shared/session-mcp.ts): Claude Code gets one `--mcp-config` JSON string naming
 * `skribly mcp`, Codex gets two `-c` overrides of `mcp_servers.skribly`, every other agent gets nothing, a command
 * with spaces or quotes stays one valid value, and nothing asks for write tools.
 */
import { describe, expect, it } from 'vitest'
import { canAutoApproveUnattended, SAFE_MCP_DEFAULTS, sessionMcpArgs } from '../src/shared/session-mcp'

describe('session MCP flags', () => {
  it('hands Claude Code the server as one JSON value', () => {
    const args = sessionMcpArgs('claude')
    expect(args[0]).toBe('--mcp-config')
    expect(JSON.parse(args[1])).toEqual({ mcpServers: { skribly: { command: 'skribly', args: ['mcp'] } } })
    expect(args).toHaveLength(2)
  })

  it('hands Codex the server as two config overrides', () => {
    expect(sessionMcpArgs('codex')).toEqual([
      '-c',
      'mcp_servers.skribly.command="skribly"',
      '-c',
      'mcp_servers.skribly.args=["mcp"]'
    ])
  })

  it('keeps an odd command one valid value', () => {
    const command = 'C:\\Program Files\\Skribly "Agent"\\skribly.cmd'
    expect(JSON.parse(sessionMcpArgs('claude', command)[1]).mcpServers.skribly.command).toBe(command)
    expect(JSON.parse(sessionMcpArgs('codex', command)[1].split('=').slice(1).join('='))).toBe(command)
  })

  it('gives other agents nothing and never asks for write tools', () => {
    for (const agent of ['cursor', 'gemini', 'opencode', 'aider', 'custom:mine'])
      expect(sessionMcpArgs(agent)).toEqual([])
    expect(JSON.stringify([sessionMcpArgs('claude'), sessionMcpArgs('codex')])).not.toContain('allow-writes')
  })

  it('auto-approves only readOnlyHint non-destructive tools in unattended sessions', () => {
    expect(SAFE_MCP_DEFAULTS.readOnly).toBe(true)
    expect(SAFE_MCP_DEFAULTS.riskyToolGroupsEnabled).toBe(false)
    expect(canAutoApproveUnattended({ annotations: { readOnlyHint: true } })).toBe(true)
    expect(canAutoApproveUnattended({ annotations: { readOnlyHint: true, destructiveHint: true } })).toBe(false)
    expect(canAutoApproveUnattended({ annotations: { readOnlyHint: false } })).toBe(false)
    expect(canAutoApproveUnattended({})).toBe(false)
  })
})
