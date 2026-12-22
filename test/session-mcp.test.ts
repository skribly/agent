/*
 * Tests of the per-pane MCP flags (src/shared/session-mcp.ts): Claude Code gets one `--mcp-config` JSON string naming
 * `skribly mcp`, Codex gets two `-c` overrides of `mcp_servers.skribly`, GitHub Copilot gets one
 * `--additional-mcp-config` value (the W3-A-T19 snapshot of Copilot, which is not an mcpAdd agent), every other agent
 * gets nothing, a command with spaces or quotes stays one valid value, and nothing asks for write tools.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { sessionMcpArgs, withSessionMcp } from '../src/shared/session-mcp'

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
    const command = String.raw`C:\Program Files\Skribly "Agent"\skribly.cmd`
    expect(JSON.parse(sessionMcpArgs('claude', command)[1]).mcpServers.skribly.command).toBe(command)
    expect(JSON.parse(sessionMcpArgs('codex', command)[1].split('=').slice(1).join('='))).toBe(command)
  })

  it('hands GitHub Copilot CLI the server for this session as one --additional-mcp-config value', () => {
    const args = sessionMcpArgs('copilot')
    expect(args).toHaveLength(1)
    expect(args[0]?.startsWith('--additional-mcp-config=')).toBe(true)
    expect(JSON.parse((args[0] ?? '').slice('--additional-mcp-config='.length))).toEqual({
      mcpServers: { skribly: { command: 'skribly', args: ['mcp'] } }
    })
    const command =
      'C:' +
      String.fromCharCode(92) +
      'Program Files' +
      String.fromCharCode(92) +
      'Skribly "Agent"' +
      String.fromCharCode(92) +
      'skribly.cmd'
    expect(
      JSON.parse((sessionMcpArgs('copilot', command)[0] ?? '').slice('--additional-mcp-config='.length)).mcpServers
        .skribly.command
    ).toBe(command)
  })

  it('appends the flags after the headless arguments only when the switch is on', () => {
    const base = ['-p', 'hello', '--output-format', 'stream-json']
    expect(withSessionMcp('claude', base, false)).toEqual(base)
    expect(withSessionMcp('claude', base, true)).toEqual([...base, ...sessionMcpArgs('claude')])
    expect(withSessionMcp('copilot', ['-p', 'hello'], true)).toEqual(['-p', 'hello', ...sessionMcpArgs('copilot')])
    expect(withSessionMcp('gemini', ['-p', 'hello'], true)).toEqual(['-p', 'hello'])
  })

  it('is used by headless runs (chat, pipelines) behind the same switch', () => {
    const headless = readFileSync('src/main/services/headless.ts', 'utf8')
    expect(headless).toContain('withSessionMcp(')
    expect(headless).toContain('getSettings().experimental.sessionMcp === true')
  })

  it('matches the Copilot session MCP snapshot of the read-only defaults', () => {
    expect(sessionMcpArgs('copilot')).toMatchInlineSnapshot(`
      [
        "--additional-mcp-config={"mcpServers":{"skribly":{"command":"skribly","args":["mcp"]}}}",
      ]
    `)
  })

  it('gives other agents nothing and never asks for write tools', () => {
    for (const agent of ['cursor', 'gemini', 'opencode', 'aider', 'custom:mine'])
      expect(sessionMcpArgs(agent)).toEqual([])
    expect(
      JSON.stringify([sessionMcpArgs('claude'), sessionMcpArgs('codex'), sessionMcpArgs('copilot')])
    ).not.toContain('allow-writes')
  })
})
