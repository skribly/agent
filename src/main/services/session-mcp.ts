/*
 * Decides which agent sessions of the app get the Skribly MCP server (Settings → Experimental → sessionMcp) and prepares
 * it: the two files the flags of src/shared/session-mcp.ts point at live in `session-mcp/` of the data folder and name
 * the app's own `skribly` command by its full path, so a chat, a pipeline or a kept pane finds it without the PATH of a
 * new pane.
 *
 * A person's own entry wins. When the configuration the agent would read (in the home folder, in the working folder or
 * in a folder above it up to the repository) already names a Skribly server, on or off, with write tools or without,
 * the session gets nothing, because a flag of the same name would replace that entry for the session. The same holds for
 * an entry the person switched off in Plugins & MCP, which waits in the app's stash. The files are only read. An
 * unreadable one counts as having no entry.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parse as parseJsonc } from 'jsonc-parser'
import {
  acpSessionMcp,
  NO_SESSION_MCP,
  SESSION_MCP_NAME,
  sessionMcp,
  sessionMcpFiles,
  type SessionMcp
} from '@shared/session-mcp'
import type { McpServer } from '@shared/types'
import { LEGACY_CLI } from '../legacy'
import { dataDir, readJson } from '../store'
import { paneBinDir } from './cli-shim'
import { getSettings } from './settings'
import { writeFresh } from './task-files'

type Env = Record<string, string | undefined>
type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const textOf = (file: string): string => {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

const jsonOf = (file: string): Json => {
  const data = parseJsonc(textOf(file), [], { allowTrailingComma: true }) as unknown
  return isObject(data) ? data : {}
}

const PROGRAM = new RegExp(`(^|[\\\\/])(${SESSION_MCP_NAME}|${LEGACY_CLI})(\\.cmd|\\.exe)?$`, 'i')

function namesSkribly(servers: unknown): boolean {
  if (!isObject(servers)) return false
  return Object.entries(servers).some(([name, entry]) => {
    if (name === SESSION_MCP_NAME || name === LEGACY_CLI) return true
    const command = isObject(entry) ? entry.command : undefined
    const program = Array.isArray(command) ? command[0] : command
    return typeof program === 'string' && PROGRAM.test(program.trim())
  })
}

export function foldersUp(cwd: string): string[] {
  const out: string[] = []
  let at = path.resolve(cwd)
  for (;;) {
    out.push(at)
    const parent = path.dirname(at)
    if (parent === at || fs.existsSync(path.join(at, '.git'))) return out
    at = parent
  }
}

const NAMED = `(?:${SESSION_MCP_NAME}|${LEGACY_CLI})`
const CODEX_ENTRY = new RegExp(`^\\s*(?:\\[\\s*)?mcp_servers\\s*\\.\\s*["']?${NAMED}["']?\\s*[.\\]=]`, 'm')
const CODEX_COMMAND = new RegExp(`^\\s*command\\s*=\\s*["'](?:[^"'\\n]*[\\\\/])?${NAMED}(?:\\.cmd|\\.exe)?["']`, 'm')
const GOOSE_ENTRY = new RegExp(
  `^\\s+(?:${NAMED}:|cmd:\\s*["']?(?:\\S*[\\\\/])?${NAMED}(?:\\.cmd|\\.exe)?["']?\\s*$)`,
  'm'
)

const inServers = (files: string[], key: string): boolean => files.some((file) => namesSkribly(jsonOf(file)[key]))

export function hasOwnEntry(agent: string, cwd: string, env: Env = process.env, home = os.homedir()): boolean {
  const up = foldersUp(cwd)
  const near = (...names: string[]) => up.flatMap((dir) => names.map((name) => path.join(dir, name)))
  const config = env.XDG_CONFIG_HOME || path.join(home, '.config')
  switch (agent) {
    case 'claude': {
      const own = jsonOf(path.join(env.CLAUDE_CONFIG_DIR || home, '.claude.json'))
      const projects = isObject(own.projects) ? own.projects : {}
      const local = up.map((dir) => projects[dir]).filter(isObject)
      return [own, ...local].some((x) => namesSkribly(x.mcpServers)) || inServers(near('.mcp.json'), 'mcpServers')
    }
    case 'codex': {
      const user = path.join(env.CODEX_HOME || path.join(home, '.codex'), 'config.toml')
      return [user, ...near('.codex/config.toml')]
        .map(textOf)
        .some((text) => CODEX_ENTRY.test(text) || CODEX_COMMAND.test(text))
    }
    case 'copilot': {
      const user = path.join(env.COPILOT_HOME || path.join(home, '.copilot'), 'mcp-config.json')
      return inServers([user, ...near('.mcp.json', '.github/mcp.json')], 'mcpServers')
    }
    case 'qwen':
    case 'gemini':
      return inServers(
        [path.join(home, `.${agent}`, 'settings.json'), ...near(`.${agent}/settings.json`)],
        'mcpServers'
      )
    case 'cursor':
      return inServers([path.join(home, '.cursor', 'mcp.json'), ...near('.cursor/mcp.json')], 'mcpServers')
    case 'amp': {
      const user = ['settings.json', 'settings.jsonc'].map((name) => path.join(config, 'amp', name))
      const files = [env.AMP_SETTINGS_FILE || '', ...user, ...near('.amp/settings.json', '.amp/settings.jsonc')]
      return inServers(files, 'amp.mcpServers')
    }
    case 'opencode': {
      const names = ['opencode.json', 'opencode.jsonc', 'config.json']
      const user = names.map((name) => path.join(config, 'opencode', name))
      const project = near('opencode.json', 'opencode.jsonc', '.opencode/opencode.json', '.opencode/opencode.jsonc')
      return inServers([env.OPENCODE_CONFIG || '', ...user, ...project], 'mcp')
    }
    case 'goose':
      return GOOSE_ENTRY.test(textOf(path.join(config, 'goose', 'config.yaml')))
    default:
      return false
  }
}

export function switchedOff(agent: string, cwd: string): boolean {
  const up = foldersUp(cwd)
  return readJson<{ key: string; server: McpServer; config: unknown }[]>('mcp-stash', []).some(
    ({ key, server, config }) => {
      if (server.agent !== agent || !namesSkribly({ [server.name]: config })) return false
      if (server.scope === 'user') return true
      const folder = path.dirname(server.file)
      return up.some((dir) => key.endsWith(`@${dir}`) || dir === folder || dir === path.dirname(folder))
    }
  )
}

const keepsOwn = (agent: string, cwd: string, env?: Env): boolean =>
  switchedOff(agent, cwd) || hasOwnEntry(agent, cwd, env)

function skriblyCommand(): string | undefined {
  const bin = paneBinDir()
  return bin && path.join(bin, process.platform === 'win32' ? 'skribly.cmd' : 'skribly')
}

function writtenFile(name: string, content: string): string {
  const file = path.join(dataDir(), 'session-mcp', name)
  if (textOf(file) !== content) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    writeFresh(file, content)
  }
  return file
}

export function sessionMcpFor(agent: string, cwd: string, env: Env = process.env): SessionMcp {
  if (!getSettings().experimental.sessionMcp) return NO_SESSION_MCP
  const command = skriblyCommand()
  if (!command || keepsOwn(agent, cwd, env)) return NO_SESSION_MCP
  try {
    const files = sessionMcpFiles(command)
    const server = {
      command,
      serversFile: writtenFile('servers.json', files.servers),
      bareFile: writtenFile('bare.json', files.bare)
    }
    return sessionMcp(agent, server, env)
  } catch {
    return NO_SESSION_MCP
  }
}

const ACP_AGENTS = ['claude', 'codex', 'copilot', 'qwen', 'gemini', 'cursor', 'amp', 'opencode', 'goose']

export function acpSessionMcpFor(registryId: string, cwd: string): Record<string, unknown>[] {
  if (!getSettings().experimental.sessionMcp) return []
  const command = skriblyCommand()
  const words = registryId.toLowerCase().split(/[^a-z]+/)
  const agent = ACP_AGENTS.find((id) => words.includes(id))
  return !command || (agent && keepsOwn(agent, cwd)) ? [] : acpSessionMcp(command)
}
