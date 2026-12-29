/*
 * One MCP entry for every agent session the app starts (behind the experimental switch `experimental.sessionMcp`): how
 * the Skribly MCP server (`skribly mcp`) is handed to one session, without writing any of the agent's own configuration
 * files. src/main/services/session-mcp.ts decides whether a session gets it and writes the two files named here.
 *
 * Claude Code, Qwen Code and GitHub Copilot CLI take a file with `mcpServers`, Amp a file with the servers alone, Codex
 * two `-c` overrides, Goose the command of an extension, and OpenCode a piece of configuration in
 * OPENCODE_CONFIG_CONTENT, joined to what the variable already holds. Files and single quotes instead of JSON on the
 * command line, because Windows PowerShell drops the double quotes of an argument. An agent that speaks ACP takes the
 * server in `session/new`, whatever agent it is.
 *
 * Every other agent gets nothing and starts as before: Aider has no MCP, Cursor, Droid, Crush and Kimi have no option for
 * one session, and Gemini CLI reads its system files only when an administrator owns them. The server is always the
 * read-only one: nothing here adds `--allow-writes`.
 */
export const SESSION_MCP_NAME = 'skribly'

export interface SessionMcpServer {
  command: string
  serversFile: string
  bareFile: string
}

export interface SessionMcp {
  args: string[]
  env: Record<string, string>
}

export const NO_SESSION_MCP: SessionMcp = { args: [], env: {} }

const OPENCODE_CONTENT = 'OPENCODE_CONFIG_CONTENT'

export function sessionMcpFiles(command: string): { servers: string; bare: string } {
  const bare = { [SESSION_MCP_NAME]: { command, args: ['mcp'] } }
  return { servers: JSON.stringify({ mcpServers: bare }, null, 2), bare: JSON.stringify(bare, null, 2) }
}

const tomlString = (text: string): string => (/['\n\r]/.test(text) ? JSON.stringify(text) : `'${text}'`)

function openCodeContent(command: string, before: string | undefined): string | undefined {
  let config: Record<string, unknown> = {}
  if (before?.trim()) {
    try {
      const parsed = JSON.parse(before) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
      config = parsed as Record<string, unknown>
    } catch {
      return undefined
    }
  }
  const servers = config.mcp && typeof config.mcp === 'object' ? (config.mcp as Record<string, unknown>) : {}
  const own = { type: 'local', command: [command, 'mcp'] }
  return JSON.stringify({ ...config, mcp: { [SESSION_MCP_NAME]: own, ...servers } })
}

export function sessionMcp(
  agent: string,
  server: SessionMcpServer,
  env: Record<string, string | undefined> = {}
): SessionMcp {
  const { command, serversFile, bareFile } = server
  if (agent === 'claude' || agent === 'qwen') return { args: ['--mcp-config', serversFile], env: {} }
  if (agent === 'copilot') return { args: [`--additional-mcp-config=@${serversFile}`], env: {} }
  if (agent === 'amp') return { args: ['--mcp-config', bareFile], env: {} }
  if (agent === 'codex')
    return {
      args: [
        '-c',
        `mcp_servers.${SESSION_MCP_NAME}.command=${tomlString(command)}`,
        '-c',
        `mcp_servers.${SESSION_MCP_NAME}.args=['mcp']`
      ],
      env: {}
    }
  if (agent === 'goose' && !command.includes("'")) return { args: ['--with-extension', `'${command}' mcp`], env: {} }
  if (agent === 'opencode') {
    const content = openCodeContent(command, env[OPENCODE_CONTENT])
    return content ? { args: [], env: { [OPENCODE_CONTENT]: content } } : NO_SESSION_MCP
  }
  return NO_SESSION_MCP
}

export const acpSessionMcp = (command: string): Record<string, unknown>[] => [
  { name: SESSION_MCP_NAME, command, args: ['mcp'], env: [] }
]
