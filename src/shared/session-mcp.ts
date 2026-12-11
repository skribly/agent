/*
 * One MCP entry for every agent pane the app starts (behind the experimental switch `experimental.sessionMcp`):
 * the flags that hand the Skribly MCP server (`skribly mcp`, on the PATH of every pane through the app's shim) to
 * one pane's agent, without writing any of the agent's own configuration files. Claude Code takes a JSON string through
 * `--mcp-config`, put last because that option takes several values; Codex takes two `-c` overrides of
 * `mcp_servers.skribly`. Other agents have no flag for it yet and get nothing, so their sessions start as before.
 * The server starts read-only, as `skribly mcp` always does; nothing here adds `--allow-writes`.
 * Unattended sessions auto-approve only tools annotated with `readOnlyHint: true` and without `destructiveHint: true`.
 */
export const SESSION_MCP_NAME = 'skribly'

export const SAFE_MCP_DEFAULTS = {
  readOnly: true,
  scope: 'project',
  riskyToolGroupsEnabled: false,
  autoApproveUnattended: 'readOnlyHint'
} as const

export interface McpToolHints {
  annotations?: {
    readOnlyHint?: boolean
    destructiveHint?: boolean
  }
}

export function canAutoApproveUnattended(tool: McpToolHints): boolean {
  return tool.annotations?.readOnlyHint === true && tool.annotations?.destructiveHint !== true
}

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
  return []
}
