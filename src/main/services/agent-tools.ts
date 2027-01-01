/*
 * Implements tools and command handling for running and tracking coding agent sessions.
 * It provides agents with project files, terminal commands, remembered commands, and session statistics.
 * Where the entries of one name collide, the first wins, so a project command beats a user or a plugin one; the commands
 * a live session reported are remembered because that list is the most accurate.
 * Session statistics also sum the token use of the session per model (each message once, the line with the most
 * output wins) so the toolbar can show its estimated cost; a transcript longer than the tail read is marked partial.
 * The last TodoWrite in the transcript is the agent's own task list, shown beside the subagents and the context. Each
 * subagent call is also listed with its task, kind and state (src/shared/subagents.ts).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AgentCommand, AgentId, AgentModel, AgentToolbox, SessionStats, UsageRow } from '@shared/types'
import { todosFromTool } from '@shared/agent-todos'
import { endSubagent, isSubagentTool, startSubagent, subagentCall, type SubagentRun } from '@shared/subagents'
import { run } from '../env'
import { readJson, writeJson } from '../store'
import { agentPath, agentSpec } from './agents'
import { claudeProjectKey } from './native-sessions'
import { listTerminals } from './pty'
import { parseFrontMatter } from '../../shared/front-matter'

const home = (): string => os.homedir()
const claudeHome = (): string => process.env.CLAUDE_CONFIG_DIR || path.join(home(), '.claude')

const CLAUDE_MODELS: AgentModel[] = [
  { id: 'fable', label: 'Fable', hint: 'najnowszy, najmocniejszy' },
  { id: 'opus', label: 'Opus', hint: 'trudne zadania' },
  { id: 'sonnet', label: 'Sonnet', hint: 'codzienna praca' },
  { id: 'haiku', label: 'Haiku', hint: 'szybkie i tanie' }
]

const BUILTIN: Partial<Record<AgentId, Array<[string, string]>>> = {
  claude: [
    ['model', 'Zmień model'],
    ['effort', 'Zmień poziom wysiłku'],
    ['compact', 'Skróć kontekst rozmowy'],
    ['clear', 'Zacznij rozmowę od nowa'],
    ['context', 'Pokaż użycie kontekstu'],
    ['cost', 'Pokaż koszt sesji'],
    ['usage', 'Pokaż limity planu'],
    ['agents', 'Zarządzaj subagentami'],
    ['mcp', 'Serwery MCP'],
    ['plugin', 'Wtyczki'],
    ['reload-plugins', 'Włącz zmiany we wtyczkach'],
    ['memory', 'Edytuj pamięć projektu'],
    ['permissions', 'Uprawnienia narzędzi'],
    ['hooks', 'Haki'],
    ['init', 'Utwórz CLAUDE.md'],
    ['review', 'Przegląd kodu'],
    ['resume', 'Wróć do innej sesji'],
    ['rewind', 'Cofnij rozmowę i kod'],
    ['remote-control', 'Steruj sesją z telefonu lub claude.ai'],
    ['doctor', 'Sprawdź instalację']
  ],
  codex: [
    ['model', 'Zmień model'],
    ['status', 'Stan sesji'],
    ['diff', 'Pokaż zmiany'],
    ['review', 'Przegląd kodu'],
    ['compact', 'Skróć kontekst rozmowy'],
    ['mcp', 'Serwery MCP'],
    ['new', 'Nowa rozmowa'],
    ['init', 'Utwórz AGENTS.md']
  ],
  cursor: [
    ['model', 'Zmień model'],
    ['compress', 'Skróć kontekst rozmowy'],
    ['new-chat', 'Nowa rozmowa'],
    ['rules', 'Reguły'],
    ['mcp', 'Serwery MCP']
  ],
  gemini: [
    ['model', 'Zmień model'],
    ['compress', 'Skróć kontekst rozmowy'],
    ['clear', 'Wyczyść rozmowę'],
    ['memory', 'Pamięć'],
    ['mcp', 'Serwery MCP'],
    ['stats', 'Statystyki sesji'],
    ['tools', 'Narzędzia']
  ]
}

const COMMAND_DIRS: Partial<
  Record<AgentId, Array<{ dir: (cwd: string) => string; source: AgentCommand['source']; ext: string }>>
> = {
  claude: [
    { dir: (cwd) => path.join(cwd, '.claude/commands'), source: 'project', ext: '.md' },
    { dir: () => path.join(claudeHome(), 'commands'), source: 'user', ext: '.md' }
  ],
  codex: [
    {
      dir: () => path.join(process.env.CODEX_HOME || path.join(home(), '.codex'), 'prompts'),
      source: 'user',
      ext: '.md'
    }
  ],
  cursor: [
    { dir: (cwd) => path.join(cwd, '.cursor/commands'), source: 'project', ext: '.md' },
    { dir: () => path.join(home(), '.cursor/commands'), source: 'user', ext: '.md' }
  ],
  gemini: [
    { dir: (cwd) => path.join(cwd, '.gemini/commands'), source: 'project', ext: '.toml' },
    { dir: () => path.join(home(), '.gemini/commands'), source: 'user', ext: '.toml' }
  ],
  opencode: [
    { dir: (cwd) => path.join(cwd, '.opencode/command'), source: 'project', ext: '.md' },
    { dir: () => path.join(home(), '.config/opencode/command'), source: 'user', ext: '.md' }
  ]
}

const SKILL_DIRS: Partial<Record<AgentId, Array<(cwd: string) => string>>> = {
  claude: [(cwd) => path.join(cwd, '.claude/skills'), () => path.join(claudeHome(), 'skills')]
}
const sharedSkills = [(cwd: string) => path.join(cwd, '.agents/skills')]

export function frontMatterDescription(text: string): string | undefined {
  const value = parseFrontMatter(text)?.fields.description
  return value ? value.slice(0, 140) : undefined
}

const headOf = (file: string): string => {
  try {
    const fd = fs.openSync(file, 'r')
    const buffer = Buffer.alloc(2048)
    const read = fs.readSync(fd, buffer, 0, buffer.length, 0)
    fs.closeSync(fd)
    return buffer.toString('utf8', 0, read)
  } catch {
    return ''
  }
}

const listDir = (dir: string): fs.Dirent[] => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

function commandFiles(dir: string, ext: string, source: AgentCommand['source'], prefix = ''): AgentCommand[] {
  const out: AgentCommand[] = []
  for (const entry of listDir(dir)) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...commandFiles(full, ext, source, `${prefix}${entry.name}:`))
    else if (entry.name.endsWith(ext))
      out.push({
        name: prefix + entry.name.slice(0, -ext.length),
        description: frontMatterDescription(headOf(full)),
        source
      })
  }
  return out
}

function skillFolders(dir: string, source: AgentCommand['source'], prefix = ''): AgentCommand[] {
  return listDir(dir)
    .filter((e) => e.isDirectory() || e.isSymbolicLink())
    .filter((e) => fs.existsSync(path.join(dir, e.name, 'SKILL.md')))
    .map((e) => ({
      name: prefix + e.name,
      description: frontMatterDescription(headOf(path.join(dir, e.name, 'SKILL.md'))),
      source
    }))
}

function claudePluginCommands(): AgentCommand[] {
  const out: AgentCommand[] = []
  const installed = readExternalJson<{ plugins?: Record<string, Array<{ installPath?: string }>> }>(
    path.join(claudeHome(), 'plugins/installed_plugins.json')
  )
  const settings = readExternalJson<{ enabledPlugins?: Record<string, boolean> }>(
    path.join(claudeHome(), 'settings.json')
  )
  for (const [id, copies] of Object.entries(installed?.plugins || {})) {
    if (settings?.enabledPlugins?.[id] === false) continue
    const root = copies[0]?.installPath
    if (!root) continue
    const name = id.split('@')[0]
    out.push(
      ...commandFiles(path.join(root, 'commands'), '.md', 'plugin', `${name}:`),
      ...skillFolders(path.join(root, 'skills'), 'plugin', `${name}:`)
    )
  }
  return out
}

function readExternalJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T
  } catch {
    return undefined
  }
}

export function uniqueCommands(list: AgentCommand[]): AgentCommand[] {
  const seen = new Set<string>()
  return list.filter((c) => (seen.has(c.name) ? false : (seen.add(c.name), true)))
}

const reportedKey = (agent: AgentId, cwd: string) => `${agent}:${cwd}`

export function rememberCommands(agent: AgentId, cwd: string, names: string[]): void {
  const all = readJson<Record<string, string[]>>('agent-commands', {})
  all[reportedKey(agent, cwd)] = names
  writeJson('agent-commands', all)
}

export function agentCommands(agent: AgentId, cwd: string): AgentCommand[] {
  const builtin = (BUILTIN[agent] || []).map(([name, description]) => ({
    name,
    description,
    source: 'builtin' as const
  }))
  const files = (COMMAND_DIRS[agent] || []).flatMap((d) => commandFiles(d.dir(cwd), d.ext, d.source))
  const skills = (SKILL_DIRS[agent] || sharedSkills).flatMap((dir, i) =>
    skillFolders(dir(cwd), i === 0 ? 'project' : 'user')
  )
  const plugins = agent === 'claude' ? claudePluginCommands() : []
  const known = uniqueCommands([...builtin, ...files, ...skills, ...plugins])
  const reported = readJson<Record<string, string[]>>('agent-commands', {})[reportedKey(agent, cwd)] || []
  const names = new Set(known.map((c) => c.name))
  return [
    ...known,
    ...reported
      .filter((n) => !names.has(n))
      .map((name) => ({ name, source: (name.includes(':') ? 'plugin' : 'user') as AgentCommand['source'] }))
  ]
}

const LISTERS: Partial<Record<AgentId, string[]>> = {
  cursor: ['models'],
  opencode: ['models'],
  antigravity: ['models']
}

export function parseModelList(output: string): AgentModel[] {
  const ids = output
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s*•-]+/, '').split(/\s+/)[0] || '')
    .filter((l) => /^[a-z0-9][\w./:-]*[a-z0-9]$/i.test(l) && /[\d/-]/.test(l))
  return [...new Set(ids)].map((id) => ({ id, label: id }))
}

const modelCache = new Map<AgentId, AgentModel[]>()

export async function agentModels(agent: AgentId, force = false): Promise<AgentModel[]> {
  const cached = force ? undefined : modelCache.get(agent)
  if (cached) return cached
  let models: AgentModel[] = agent === 'claude' ? [...CLAUDE_MODELS] : []
  if (agent === 'claude') {
    const configured = readExternalJson<{ model?: string; availableModels?: string[] }>(
      path.join(claudeHome(), 'settings.json')
    )
    for (const id of [configured?.model, ...(configured?.availableModels || [])])
      if (id && !models.some((m) => m.id === id)) models.push({ id, label: id })
  }
  const lister = LISTERS[agent]
  if (lister) {
    const result = await Promise.resolve()
      .then(() => run(agentPath(agent), lister, { timeout: 15_000 }))
      .catch(() => undefined)
    if (result?.code === 0) models = parseModelList(result.stdout)
  }
  modelCache.set(agent, models)
  return models
}

export async function agentToolbox(agent: AgentId, cwd: string, force = false): Promise<AgentToolbox> {
  const spec = agentSpec(agent)
  return {
    agent,
    models: await agentModels(agent, force),
    canPickModel: Boolean(spec.modelArgs),
    modelCommand: spec.modelCommand,
    efforts: spec.effortArgs ? ['low', 'medium', 'high', 'xhigh', 'max'] : [],
    commands: agentCommands(agent, cwd),
    remoteControl: Boolean(spec.remoteArgs),
    plugins: agent === 'claude'
  }
}

interface TranscriptBlock {
  type?: string
  name: string
  id: string
  tool_use_id: string
  is_error?: boolean
  input?: unknown
}

interface TranscriptEntry {
  type?: string
  timestamp?: string
  message?: {
    id?: string
    model?: string
    content?: TranscriptBlock[]
    usage?: {
      input_tokens?: number
      output_tokens?: number
      cache_read_input_tokens?: number
      cache_creation_input_tokens?: number
      cache_creation?: { ephemeral_1h_input_tokens?: number } | null
    }
  } | null
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

export function parseTranscript(text: string): SessionStats {
  const started = new Set<string>()
  const finished = new Set<string>()
  let runs: SubagentRun[] = []
  const stats: SessionStats = { subagents: 0, subagentsRunning: 0 }
  const messages = new Map<string, UsageRow>()
  let n = 0
  for (const line of text.split('\n')) {
    if (!line.includes('"type"')) continue
    let entry: TranscriptEntry | null
    try {
      entry = JSON.parse(line) as TranscriptEntry | null
    } catch {
      continue
    }
    const message = entry?.message
    if (!message || !Array.isArray(message.content)) continue
    const at = Date.parse(entry?.timestamp ?? '') || undefined
    if (entry?.type === 'assistant') {
      if (message.model && !String(message.model).startsWith('<')) stats.model = message.model
      if (message.usage) {
        const u = message.usage
        stats.contextTokens =
          (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)
        const model = typeof message.model === 'string' ? message.model : ''
        if (model && !model.startsWith('<')) {
          const row: UsageRow = {
            agent: 'claude',
            model,
            input: count(u.input_tokens),
            output: count(u.output_tokens),
            cacheWrite: count(u.cache_creation_input_tokens),
            cacheRead: count(u.cache_read_input_tokens)
          }
          const write1h = Math.min(row.cacheWrite, count(u.cache_creation?.ephemeral_1h_input_tokens))
          if (write1h) row.write1h = write1h
          const key = message.id || `#${n++}`
          const had = messages.get(key)
          if (!had || had.output < row.output) messages.set(key, row)
        }
      }
      for (const block of message.content) {
        if (block.type === 'tool_use' && isSubagentTool(block.name)) {
          started.add(block.id)
          runs = startSubagent(runs, { id: block.id, ...subagentCall(block.input), at })
        }
        if (block.type === 'tool_use') {
          const todos = todosFromTool(block.name, block.input)
          if (todos) stats.todos = todos
        }
      }
    }
    if (entry?.type === 'user')
      for (const block of message.content)
        if (block.type === 'tool_result' && started.has(block.tool_use_id)) {
          finished.add(block.tool_use_id)
          runs = endSubagent(runs, block.tool_use_id, { failed: block.is_error === true, at })
        }
  }
  stats.subagents = started.size
  stats.subagentsRunning = started.size - finished.size
  if (runs.length) stats.subagentList = runs
  if (messages.size) stats.usage = [...messages.values()]
  return stats
}

const TRANSCRIPT_TAIL = 4 * 1024 * 1024

export function terminalStats(id: string): SessionStats {
  const t = listTerminals().find((x) => x.id === id)
  const empty: SessionStats = { subagents: 0, subagentsRunning: 0 }
  if (!t?.agentSession || t.agent !== 'claude') return empty
  const file = path.join(claudeHome(), 'projects', claudeProjectKey(t.cwd), `${t.agentSession}.jsonl`)
  try {
    const size = fs.statSync(file).size
    const fd = fs.openSync(file, 'r')
    const length = Math.min(size, TRANSCRIPT_TAIL)
    const buffer = Buffer.alloc(length)
    fs.readSync(fd, buffer, 0, length, size - length)
    fs.closeSync(fd)
    const stats = parseTranscript(buffer.toString('utf8'))
    if (size > length && stats.usage) stats.usagePartial = true
    return stats
  } catch {
    return empty
  }
}
