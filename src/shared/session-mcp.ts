/*
 * One MCP entry for every agent pane the app starts (behind the experimental switch `experimental.sessionMcp`):
 * the flags that hand the Skribly MCP server (`skribly mcp`, on the PATH of every pane through the app's shim) to
 * one pane's agent, without writing any of the agent's own configuration files. Claude Code takes a JSON string through
 * `--mcp-config`, put last because that option takes several values; Codex takes two `-c` overrides of
 * `mcp_servers.skribly`. GitHub Copilot CLI takes `--additional-mcp-config=<json>`, which adds a server for that
 * session only and overrides an installed server of the same name. Other agents have no flag for it yet and get
 * nothing, so their sessions start as before. Headless runs (chat, pipelines) use the same flags, appended last.
 * The server starts read-only, as `skribly mcp` always does; nothing here adds `--allow-writes`.
 */
export const SESSION_MCP_NAME = 'skribly'
export function sessionMcpArgs(agent: string, command: string = SESSION_MCP_NAME): string[] {
  if (agent === 'claude')
    return ['--mcp-config', JSON.stringify({ mcpServers: { [SESSION_MCP_NAME]: { command, args: ['mcp'] } } })]
  if (agent === 'codex')
    return [
      '-c',
      `mcp_servers.${SESSION_MCP_NAME}.command=${JSON.stringify(command)}`,
      '-c',
      `mcp_servers.${SESSION_MCP_NAME}.args=["mcp"]`
    ]
  if (agent === 'copilot')
    return [
      `--additional-mcp-config=${JSON.stringify({ mcpServers: { [SESSION_MCP_NAME]: { command, args: ['mcp'] } } })}`
    ]
  return []
}

export function withSessionMcp(agent: string, args: string[], enabled: boolean): string[] {
  return enabled ? [...args, ...sessionMcpArgs(agent)] : args
}
