/*
 * Manages external application integrations and their local configuration.
 * It handles browser sessions, integration credentials, and project connections exposed through the UI.
 * Claude Code plugins, the MCP servers of the agents and the bridge from Claude Design to code. Whatever can goes through
 * `claude plugin` and `claude mcp`, which guard the file format and the locks themselves; without the CLI the documented
 * keys of the settings files are changed. Files are written through a temporary file so an interrupted write never
 * leaves cut JSON, and the last JSON line of `--json` output carries the message. A settings file inside a project
 * (`.mcp.json`, `.cursor/mcp.json`, `.gemini/settings.json`) is refused when the file or a folder on its way from the
 * project is a symbolic link, so a cloned repository cannot point the write at the person's own settings or elsewhere. A local copy of the Anthropic plugin
 * catalog gives names and surfaces, and is the catalog when there is no CLI or the network switch is on. Codex keeps
 * servers in TOML (only the [mcp_servers.X] headers and a few keys are read; subtables belong to the server) and reads
 * only the user configuration. Servers of a project's .mcp.json belong to the repository, so they are switched in the
 * local settings without touching the file; formats without a disabled flag put the entry in a Skribly stash and
 * restore it on switch on. Files downloaded from claude.ai in the Skribly browser go to a folder of their own, and an
 * archive with a single folder is unpacked without the extra level. A server added from the app passes the safe defaults of
 * mcp-safety.ts first (variable references, no literal secret in a project file, https for remote servers) and, for
 * Gemini CLI and Cursor, is written with their auto-approval closed.
 */
import { app, BrowserWindow, dialog, session } from 'electron'
import { applyEdits, modify, parse as parseJsonc, type FormattingOptions, type ParseError } from 'jsonc-parser'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { unzipSync } from 'fflate'
import type {
  AgentId,
  ClaudePlugin,
  DesignDownload,
  McpAgent,
  McpServer,
  McpSpec,
  PluginCatalog,
  PluginScope,
  TerminalInfo
} from '@shared/types'
import { emit } from '../bus'
import { run } from '../env'
import { PROJECT_DIR } from '../legacy'
import { readJson, writeJson } from '../store'
import { resolveAgent } from './agents'
import { guard, networkBlocked } from './network'
import { excludeLocally } from './git'
import { getProject, listProjects } from './projects'
import { createTerminal } from './pty'
import { slug } from './tasks'
import { mt } from './ui-language'
import { eachSequential } from '../sequential'
import { agentSafeguards, safeMcpSpec } from './mcp-safety'

export const home = os.homedir()
const activeHome = (): string => process.env.SKRIBLY_TEST_HOME || home
const DIRECTORY_CACHE = path.join(home, '.claude', 'plugins', 'plugin-directory-cache-v2.json')
const DIRECTORY = 'anthropic-plugin-directory'

export type Json = Record<string, unknown>

export const readFile = <T>(file: string, fallback: T): T => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

function linkedInsideProject(file: string): boolean {
  for (const project of listProjects()) {
    const rel = path.relative(project.path, file)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) continue
    let at = project.path
    for (const part of rel.split(path.sep)) {
      at = path.join(at, part)
      try {
        if (fs.lstatSync(at).isSymbolicLink()) return true
      } catch {
        break
      }
    }
  }
  return false
}

export function writeFile(file: string, value: unknown): void {
  if (linkedInsideProject(file))
    throw new Error('Odmowa: plik konfiguracji w projekcie prowadzi przez dowiązanie symboliczne.')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.skribly-${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  try {
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' })
    fs.renameSync(tmp, file)
  } catch (error) {
    fs.rmSync(tmp, { force: true })
    throw error
  }
}

function detectFormatting(text: string): FormattingOptions {
  const indent = text.match(/^[ \t]+/m)?.[0]
  return {
    tabSize: indent && indent[0] !== '\t' ? indent.length : 2,
    insertSpaces: !indent || indent[0] !== '\t',
    eol: text.includes('\r\n') ? '\r\n' : '\n'
  }
}

export function parseJsoncConfig(file: string): { raw: string; data: Json; existed: boolean } {
  if (!fs.existsSync(file)) return { raw: '{}\n', data: {}, existed: false }
  const raw = fs.readFileSync(file, 'utf8')
  const errors: ParseError[] = []
  const parsed = parseJsonc(raw, errors, { allowTrailingComma: true }) as unknown
  if (errors.length > 0 || !parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(
      `Nie można zmienić konfiguracji MCP: plik ${file} zawiera błędy składni JSON/JSONC i nie został nadpisany.`
    )
  }
  return { raw, data: parsed as Json, existed: true }
}

const MAX_MCP_BACKUPS = 10

export function backupMcpFile(file: string, agent: string): string | undefined {
  if (!fs.existsSync(file)) return undefined
  const dir = path.join(app.getPath('userData'), 'backups', 'mcp')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const stamp = `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.hrtime.bigint()}`
  const dest = path.join(dir, `${agent}-${stamp}-${path.basename(file)}`)
  fs.copyFileSync(file, dest)
  try {
    fs.chmodSync(dest, 0o600)
  } catch {}
  const prefix = `${agent}-`
  const own = fs
    .readdirSync(dir)
    .filter((name) => name.startsWith(prefix))
    .toSorted()
  if (own.length > MAX_MCP_BACKUPS) {
    for (const stale of own.slice(0, own.length - MAX_MCP_BACKUPS)) {
      try {
        fs.unlinkSync(path.join(dir, stale))
      } catch {}
    }
  }
  return dest
}

export function editJsoncConfigBatch(
  file: string,
  agent: string,
  edits: ReadonlyArray<{ path: string[]; value: unknown }>
): void {
  if (linkedInsideProject(file))
    throw new Error('Odmowa: plik konfiguracji w projekcie prowadzi przez dowiązanie symboliczne.')
  const { raw, existed } = parseJsoncConfig(file)
  if (existed) backupMcpFile(file, agent)
  const formattingOptions = detectFormatting(raw)
  let next = raw
  for (const edit of edits) {
    next = applyEdits(next, modify(next, edit.path, edit.value, { formattingOptions }))
  }
  const output = next.endsWith('\n') ? next : `${next}\n`
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.skribly-${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  try {
    fs.writeFileSync(tmp, output, { flag: 'wx' })
    fs.renameSync(tmp, file)
  } catch (error) {
    fs.rmSync(tmp, { force: true })
    throw error
  }
}

export function editJsoncConfig(file: string, agent: string, jsonPath: string[], value: unknown): void {
  editJsoncConfigBatch(file, agent, [{ path: jsonPath, value }])
}

export const projectPath = (projectId?: string): string | undefined =>
  projectId ? getProject(projectId).path : undefined

function cliMessage(out: string): string {
  const last = out.trim().split('\n').findLast(Boolean) || ''
  try {
    const data = JSON.parse(last) as Json
    return String(data.message || data.error || data.result || last)
  } catch {
    return last
  }
}

async function claudeCli(args: string[], cwd?: string, timeout = 180_000): Promise<string> {
  const bin = resolveAgent('claude')
  if (!bin)
    throw new Error(
      'Nie znaleziono Claude Code. Zainstaluj CLI (npm install -g @anthropic-ai/claude-code) albo rozszerzenie Claude Code w VS Code.'
    )
  const r = await run(bin, args, { cwd: cwd || home, timeout })
  if (r.code !== 0)
    throw new Error(cliMessage(r.stdout) || r.stderr.trim() || `claude ${args.slice(0, 2).join(' ')} nie powiódł się`)
  return r.stdout
}

interface DirectoryMeta {
  title: string
  summary: string
  surfaces: string[]
  repo?: string
}

function directoryMeta(): Map<string, DirectoryMeta> {
  const data = readFile<{ listings?: Array<Json>; entryNames?: Record<string, string> }>(DIRECTORY_CACHE, {})
  const names = data.entryNames || {}
  const out = new Map<string, DirectoryMeta>()
  for (const listing of data.listings || []) {
    const id = String(listing.id || '')
    const name = names[id] || slug(String(listing.name || ''))
    if (!name) continue
    const repository = ((listing.source as Json | undefined)?.repository as Json | undefined)?.url
    out.set(name, {
      title: String(listing.name || name),
      summary: String(listing.summary || ''),
      surfaces: Array.isArray(listing.surfaces) ? (listing.surfaces as string[]) : [],
      repo: typeof repository === 'string' ? repository : undefined
    })
  }
  return out
}

interface RawPlugin {
  pluginId?: string
  id?: string
  name?: string
  description?: string
  marketplaceName?: string
  marketplace?: string
  version?: string
  source?: { url?: string; repo?: string }
  enabled?: boolean
  scope?: PluginScope
}

function toPlugin(raw: RawPlugin, meta: Map<string, DirectoryMeta>, installed: boolean): ClaudePlugin {
  const id = raw.pluginId || raw.id || `${raw.name}@${raw.marketplaceName || raw.marketplace || DIRECTORY}`
  const name = raw.name || id.split('@')[0]
  const info = meta.get(name)
  const repo =
    raw.source?.url?.replace(/\.git$/, '') || (raw.source?.repo ? `https://github.com/${raw.source.repo}` : info?.repo)
  return {
    id,
    name,
    title: info?.title || name,
    description: raw.description || info?.summary || '',
    marketplace: raw.marketplaceName || raw.marketplace || id.split('@')[1] || '',
    version: raw.version,
    repo,
    surfaces: info?.surfaces || [],
    installed,
    enabled: installed && raw.enabled !== false,
    scope: raw.scope
  }
}

const settingsFile = (scope: PluginScope, cwd?: string): string => {
  if (scope === 'user') return path.join(home, '.claude', 'settings.json')
  if (!cwd) throw new Error('Wybierz projekt — ten zakres zapisuje ustawienia w jego katalogu .claude/.')
  return path.join(cwd, '.claude', scope === 'project' ? 'settings.json' : 'settings.local.json')
}

function catalogFromSettings(
  meta: Map<string, DirectoryMeta>,
  cwd?: string
): Pick<PluginCatalog, 'installed' | 'available'> {
  const enabled = new Map<string, { on: boolean; scope: PluginScope }>()
  for (const scope of ['user', 'project', 'local'] as PluginScope[]) {
    if (scope !== 'user' && !cwd) continue
    const map = readFile<Json>(settingsFile(scope, cwd), {}).enabledPlugins as Record<string, boolean> | undefined
    for (const [id, on] of Object.entries(map || {})) enabled.set(id, { on: Boolean(on), scope })
  }
  const installed = [...enabled].map(([id, s]) =>
    Object.assign({}, toPlugin({ pluginId: id }, meta, true), { enabled: s.on, scope: s.scope })
  )
  const taken = new Set(installed.map((p) => p.name))
  const available = [...meta]
    .filter(([name]) => !taken.has(name))
    .map(([name, info]) => toPlugin({ name, marketplaceName: DIRECTORY, description: info.summary }, meta, false))
  return { installed, available }
}

let catalogCache: { at: number; key: string; value: PluginCatalog } | undefined

export async function pluginsCatalog(projectId?: string, force = false): Promise<PluginCatalog> {
  const cwd = projectPath(projectId)
  const key = cwd || ''
  if (!force && catalogCache?.key === key && Date.now() - catalogCache.at < 10 * 60_000) return catalogCache.value
  const meta = directoryMeta()
  const cli = resolveAgent('claude')
  let value: PluginCatalog
  if (cli && networkBlocked('claude-plugins')) {
    value = { cli, ...catalogFromSettings(meta, cwd) }
  } else if (cli) {
    try {
      const data = JSON.parse(await claudeCli(['plugin', 'list', '--json', '--available'], cwd)) as {
        installed?: RawPlugin[]
        available?: RawPlugin[]
      }
      const installed = (data.installed || []).map((p) => toPlugin(p, meta, true))
      const ids = new Set(installed.map((p) => p.id))
      value = {
        cli,
        installed,
        available: (data.available || []).map((p) => toPlugin(p, meta, false)).filter((p) => !ids.has(p.id))
      }
    } catch (error) {
      value = { cli, ...catalogFromSettings(meta, cwd), error: (error as Error).message }
    }
  } else {
    value = {
      ...catalogFromSettings(meta, cwd),
      error: 'Nie znaleziono Claude Code — katalog pochodzi z lokalnej kopii, a włączanie zmienia pliki ustawień.'
    }
  }
  catalogCache = { at: Date.now(), key, value }
  return value
}

export async function pluginToggle(opts: {
  id: string
  enabled: boolean
  scope: PluginScope
  projectId?: string
}): Promise<void> {
  const cwd = projectPath(opts.projectId)
  catalogCache = undefined
  if (resolveAgent('claude')) {
    await claudeCli(['plugin', opts.enabled ? 'enable' : 'disable', opts.id, '--scope', opts.scope, '--json'], cwd)
    return
  }
  const file = settingsFile(opts.scope, cwd)
  editJsoncConfig(file, 'claude', ['enabledPlugins', opts.id], opts.enabled)
}

export async function pluginInstall(opts: { id: string; scope: PluginScope; projectId?: string }): Promise<string> {
  guard('claude-plugins')
  catalogCache = undefined
  const out = await claudeCli(
    ['plugin', 'install', opts.id, '--scope', opts.scope, '--json'],
    projectPath(opts.projectId),
    300_000
  )
  return cliMessage(out) || `Zainstalowano ${opts.id}.`
}

export async function pluginUninstall(opts: { id: string; scope: PluginScope; projectId?: string }): Promise<string> {
  catalogCache = undefined
  const out = await claudeCli(
    ['plugin', 'uninstall', opts.id, '--scope', opts.scope, '--json'],
    projectPath(opts.projectId)
  )
  return cliMessage(out) || `Odinstalowano ${opts.id}.`
}

interface StashEntry {
  key: string
  server: McpServer
  config: unknown
}

export const stashKey = (s: Pick<McpServer, 'agent' | 'scope' | 'file' | 'name'>) =>
  `${s.agent}|${s.scope}|${s.file}|${s.name}`
const readStash = () => readJson<StashEntry[]>('mcp-stash', [])

function describe(config: Json): Pick<McpServer, 'transport' | 'target'> {
  const url = config.url || config.httpUrl || config.serverUrl
  if (typeof url === 'string')
    return {
      transport: String(config.type || (config.httpUrl ? 'http' : 'sse')).replace('streamable-http', 'http'),
      target: url
    }
  const args = Array.isArray(config.args) ? (config.args as string[]) : []
  return { transport: 'stdio', target: [config.command, ...args].filter(Boolean).join(' ') }
}

export const codexFile = () => path.join(process.env.CODEX_HOME || path.join(activeHome(), '.codex'), 'config.toml')

const TOML_SPACE = /\s/
const TOML_LINE_END = /[\n\r\u2028\u2029]/

function lastLineEnd(line: string): number {
  for (let at = line.length - 1; at >= 0; at -= 1) {
    if (TOML_LINE_END.test(line[at] ?? '')) return at
  }
  return -1
}

function tomlSuffix(line: string, from: number, lastEnd: number): boolean {
  let at = from
  while (at < line.length && TOML_SPACE.test(line[at] ?? '')) at += 1
  return at === line.length || (line[at] === '#' && lastEnd <= at)
}

function validCodexHeader(line: string): boolean {
  let at = 0
  while (line[at] === '[') at += 1
  if (at < 1 || at > 2) return false
  const close = line.indexOf(']', at)
  if (close <= at) return false
  if (line.slice(at, close).includes('[')) return false
  let next = close + 1
  if (line[next] === ']') next += 1
  return tomlSuffix(line, next, lastLineEnd(line))
}

function codexHeader(line: string): string | undefined {
  let at = 0
  while (at < line.length && TOML_SPACE.test(line[at] ?? '')) at += 1
  if (line[at] !== '[') return undefined
  const start = at + 1
  const lastEnd = lastLineEnd(line)
  for (let close = line.indexOf(']', start + 1); close >= 0; close = line.indexOf(']', close + 1)) {
    if (tomlSuffix(line, close + 1, lastEnd)) {
      const inner = line.slice(start, close)
      return TOML_LINE_END.test(inner) ? undefined : inner
    }
  }
  return undefined
}

export function validateCodexToml(text: string, file: string): void {
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    if (trimmed.startsWith('[')) {
      if (!validCodexHeader(trimmed)) {
        throw new Error(
          `Nie można zmienić konfiguracji Codex: plik ${file} zawiera błąd składni TOML w linii ${i + 1}.`
        )
      }
      continue
    }
    const eq = trimmed.indexOf('=')
    if (eq <= 0) {
      throw new Error(`Nie można zmienić konfiguracji Codex: plik ${file} zawiera błąd składni TOML w linii ${i + 1}.`)
    }
    const val = trimmed.slice(eq + 1).trim()
    if (!val) {
      throw new Error(`Nie można zmienić konfiguracji Codex: plik ${file} zawiera błąd składni TOML w linii ${i + 1}.`)
    }
    let inDouble = false
    let inSingle = false
    let escaped = false
    for (const ch of val) {
      if (escaped) {
        escaped = false
        continue
      }
      if (ch === '\\' && inDouble) {
        escaped = true
        continue
      }
      if (ch === '"' && !inSingle) inDouble = !inDouble
      else if (ch === "'" && !inDouble) inSingle = !inSingle
    }
    if (inDouble || inSingle) {
      throw new Error(`Nie można zmienić konfiguracji Codex: plik ${file} zawiera niedomknięty napis w linii ${i + 1}.`)
    }
  }
}
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const sectionHeader = (name: string) =>
  new RegExp(`^\\s*\\[\\s*mcp_servers\\.(?:"${escapeRe(name)}"|${escapeRe(name)})\\s*\\]\\s*(#[^\\n]*)?$`)

function withoutComment(raw: string): string {
  const quote = Math.max(raw.lastIndexOf('"'), raw.lastIndexOf("'"))
  for (let hash = raw.indexOf('#', quote + 1); hash > 0; hash = raw.indexOf('#', hash + 1)) {
    if (raw[hash - 1].trim() === '') return raw.slice(0, hash).trimEnd()
  }
  return raw
}

function tomlValue(raw: string): string {
  const value = withoutComment(raw)
  const strings = [...value.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2])
  if (value.startsWith('[')) return strings.join(' ')
  return /^["']/.test(value) ? (strings[0] ?? '') : value
}

export function parseCodexServers(text: string, file: string): McpServer[] {
  const out: McpServer[] = []
  let current: { name: string; values: Record<string, string> } | undefined
  let inSubtable = false
  const flush = () => {
    if (!current) return
    const v = current.values
    out.push({
      name: current.name,
      agent: 'codex',
      scope: 'user',
      enabled: v.enabled !== 'false',
      transport: v.url ? 'http' : 'stdio',
      target: v.url || [v.command, v.args].filter(Boolean).join(' '),
      file
    })
  }
  for (const line of text.split(/\r?\n/)) {
    const header = codexHeader(line)
    if (header !== undefined) {
      const m = /^mcp_servers\.(?:"([^"]+)"|([\w-]+))$/.exec(header.trim())
      if (m) {
        flush()
        current = { name: m[1] || m[2], values: {} }
        inSubtable = false
      } else if (header.trim().startsWith('mcp_servers.')) {
        inSubtable = true
      } else {
        flush()
        current = undefined
      }
      continue
    }
    const kv = /^\s*(\w+)\s*=\s*(\S[\s\S]*)$/.exec(line)
    if (current && !inSubtable && kv) current.values[kv[1]] = tomlValue(kv[2].trimEnd())
  }
  flush()
  return out
}

export function setCodexEnabled(text: string, name: string, enabled: boolean): string | undefined {
  const lines = text.split('\n')
  const start = lines.findIndex((l) => sectionHeader(name).test(l))
  if (start < 0) return undefined
  let end = start + 1
  while (end < lines.length && !/^\s*\[/.test(lines[end])) end++
  const at = lines.slice(start + 1, end).findIndex((l) => /^\s*enabled\s*=/.test(l))
  const line = `enabled = ${enabled}${lines[start].endsWith('\r') ? '\r' : ''}`
  if (at >= 0) lines[start + 1 + at] = line
  else lines.splice(start + 1, 0, line)
  return lines.join('\n')
}

function codexServers(): McpServer[] {
  const file = codexFile()
  try {
    return parseCodexServers(fs.readFileSync(file, 'utf8'), file)
  } catch {
    return []
  }
}

function codexToggle(name: string, enabled: boolean): void {
  const file = codexFile()
  const raw = fs.readFileSync(file, 'utf8')
  validateCodexToml(raw, file)
  const next = setCodexEnabled(raw, name, enabled)
  if (next === undefined) throw new Error(`Nie ma serwera ${name} w ${file}.`)
  backupMcpFile(file, 'codex')
  fs.writeFileSync(file, next)
}

export interface JsonSource {
  agent: McpAgent
  scope: PluginScope
  file: string
  at: string[]
}

export function jsonSources(cwd?: string): JsonSource[] {
  const h = activeHome()
  const list: JsonSource[] = [
    { agent: 'claude', scope: 'user', file: path.join(h, '.claude.json'), at: ['mcpServers'] },
    { agent: 'cursor', scope: 'user', file: path.join(h, '.cursor', 'mcp.json'), at: ['mcpServers'] },
    { agent: 'gemini', scope: 'user', file: path.join(h, '.gemini', 'settings.json'), at: ['mcpServers'] }
  ]
  if (cwd) {
    list.push(
      { agent: 'claude', scope: 'local', file: path.join(h, '.claude.json'), at: ['projects', cwd, 'mcpServers'] },
      { agent: 'claude', scope: 'project', file: path.join(cwd, '.mcp.json'), at: ['mcpServers'] },
      { agent: 'cursor', scope: 'project', file: path.join(cwd, '.cursor', 'mcp.json'), at: ['mcpServers'] },
      { agent: 'gemini', scope: 'project', file: path.join(cwd, '.gemini', 'settings.json'), at: ['mcpServers'] }
    )
  }
  return list
}

export const dig = (data: Json, at: string[]): Json | undefined =>
  at.reduce<Json | undefined>((node, key) => (node?.[key] as Json | undefined) ?? undefined, data)

function disabledProjectServers(cwd: string): Set<string> {
  const lists = [
    readFile<Json>(path.join(cwd, '.claude', 'settings.local.json'), {}).disabledMcpjsonServers,
    readFile<Json>(path.join(cwd, '.claude', 'settings.json'), {}).disabledMcpjsonServers,
    dig(readFile<Json>(path.join(home, '.claude.json'), {}), ['projects', cwd])?.disabledMcpjsonServers
  ]
  return new Set(lists.flatMap((l) => (Array.isArray(l) ? (l as string[]) : [])))
}

export function mcpList(projectId?: string): McpServer[] {
  const cwd = projectPath(projectId)
  const out: McpServer[] = []
  const disabled = cwd ? disabledProjectServers(cwd) : new Set<string>()
  for (const src of jsonSources(cwd)) {
    const servers = dig(readFile<Json>(src.file, {}), src.at)
    for (const [name, config] of Object.entries(servers || {})) {
      const enabled =
        !(src.agent === 'claude' && src.scope === 'project' && disabled.has(name)) && (config as Json).disabled !== true
      out.push({ name, agent: src.agent, scope: src.scope, file: src.file, enabled, ...describe(config as Json) })
    }
  }
  out.push(...codexServers())
  for (const entry of readStash()) {
    const s = entry.server
    const belongs = s.scope === 'user' || (cwd && (entry.key.endsWith(`@${cwd}`) || s.file.startsWith(cwd + path.sep)))
    if (belongs && !out.some((o) => stashKey(o) === stashKey(s))) out.push({ ...s, enabled: false })
  }
  return out.toSorted((a, b) => a.agent.localeCompare(b.agent) || a.name.localeCompare(b.name))
}

export async function mcpToggle(opts: { server: McpServer; enabled: boolean; projectId?: string }): Promise<void> {
  const s = opts.server
  const cwd = projectPath(opts.projectId)
  if (s.agent === 'codex') return codexToggle(s.name, opts.enabled)

  if (s.agent === 'claude' && s.scope === 'project') {
    if (!cwd) throw new Error('Wybierz projekt.')
    const file = path.join(cwd, '.claude', 'settings.local.json')
    const { data } = parseJsoncConfig(file)
    const off = new Set((data.disabledMcpjsonServers as string[] | undefined) || [])
    const on = new Set((data.enabledMcpjsonServers as string[] | undefined) || [])
    if (opts.enabled) {
      off.delete(s.name)
      on.add(s.name)
    } else {
      off.add(s.name)
      on.delete(s.name)
    }
    editJsoncConfigBatch(file, 'claude', [
      { path: ['disabledMcpjsonServers'], value: [...off] },
      { path: ['enabledMcpjsonServers'], value: [...on] }
    ])
    await excludeLocally(cwd, '.claude/settings.local.json')
    return
  }

  const src = jsonSources(cwd).find((x) => x.agent === s.agent && x.scope === s.scope && x.file === s.file)
  if (!src) throw new Error('Nie znaleziono pliku konfiguracji tego serwera.')
  const key = stashKey(s) + (s.scope === 'local' && cwd ? `@${cwd}` : '')
  const stash = readStash()
  const useCli = s.agent === 'claude' && Boolean(resolveAgent('claude'))

  if (!opts.enabled) {
    const { data } = parseJsoncConfig(src.file)
    const servers = dig(data, src.at)
    const config = servers?.[s.name]
    if (!config) throw new Error(`Serwer ${s.name} jest już wyłączony albo usunięty.`)
    writeJson('mcp-stash', [...stash.filter((e) => e.key !== key), { key, server: { ...s, enabled: false }, config }])
    if (useCli) await claudeCli(['mcp', 'remove', s.name, '--scope', s.scope], cwd)
    else editJsoncConfig(src.file, s.agent, [...src.at, s.name], undefined)
    return
  }

  const entry = stash.find((e) => e.key === key)
  if (!entry) throw new Error(`Skribly nie ma zapisanej konfiguracji serwera ${s.name}.`)
  if (useCli) await claudeCli(['mcp', 'add-json', s.name, JSON.stringify(entry.config), '--scope', s.scope], cwd)
  else editJsoncConfig(src.file, s.agent, [...src.at, s.name], entry.config)
  writeJson(
    'mcp-stash',
    stash.filter((e) => e.key !== key)
  )
}

const envRef = (agent: McpAgent, name: string): string => (agent === 'cursor' ? `\${env:${name}}` : `\${${name}}`)
const envRefs = (agent: McpAgent, spec: McpSpec): Record<string, string> => ({
  ...spec.env,
  ...Object.fromEntries((spec.envVars || []).map((n) => [n, envRef(agent, n)]))
})

export function mcpConfig(agent: McpAgent, spec: McpSpec): Json {
  if (spec.transport === 'stdio') {
    const env = envRefs(agent, spec)
    const base: Json = { command: spec.command, args: spec.args || [], ...(Object.keys(env).length ? { env } : {}) }
    return agent === 'claude' ? { type: 'stdio', ...base } : base
  }
  const merged = {
    ...spec.headers,
    ...(spec.bearerTokenEnv ? { Authorization: `Bearer ${envRef(agent, spec.bearerTokenEnv)}` } : {})
  }
  const headers = Object.keys(merged).length ? { headers: merged } : {}
  if (agent === 'gemini')
    return spec.transport === 'http' ? { httpUrl: spec.url, ...headers } : { url: spec.url, ...headers }
  if (agent === 'claude') return { type: spec.transport, url: spec.url, ...headers }
  return { url: spec.url, ...headers }
}

const tomlString = (v: string) => JSON.stringify(v)

export function codexSection(spec: McpSpec): string {
  const key = /^[\w-]+$/.test(spec.name) ? spec.name : tomlString(spec.name)
  const lines = [`[mcp_servers.${key}]`]
  if (spec.transport === 'stdio') {
    lines.push(
      `command = ${tomlString(spec.command || '')}`,
      `args = [${(spec.args || []).map(tomlString).join(', ')}]`
    )
    if (spec.envVars?.length) lines.push(`env_vars = [${spec.envVars.map(tomlString).join(', ')}]`)
    if (spec.env && Object.keys(spec.env).length) {
      lines.push('', `[mcp_servers.${key}.env]`, ...Object.entries(spec.env).map(([k, v]) => `${k} = ${tomlString(v)}`))
    }
  } else {
    lines.push(`url = ${tomlString(spec.url || '')}`)
    if (spec.bearerTokenEnv) lines.push(`bearer_token_env_var = ${tomlString(spec.bearerTokenEnv)}`)
    if (spec.headers && Object.keys(spec.headers).length)
      lines.push(
        `http_headers = { ${Object.entries(spec.headers)
          .map(([k, v]) => `${tomlString(k)} = ${tomlString(v)}`)
          .join(', ')} }`
      )
  }
  return lines.join('\n') + '\n'
}

export function removeCodexSection(text: string, name: string): string {
  const lines = text.split('\n')
  const out: string[] = []
  let skipping = false
  const own = new RegExp(`^\\s*\\[\\s*mcp_servers\\.(?:"${escapeRe(name)}"|${escapeRe(name)})(\\.[^\\]]+)?\\s*\\]`)
  for (const line of lines) {
    if (/^\s*\[/.test(line)) skipping = own.test(line)
    if (!skipping) out.push(line)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

const validName = (name: string) => typeof name === 'string' && /^[\w.-]{1,64}$/.test(name)

export async function mcpAdd(opts: {
  agents: McpAgent[]
  scope: PluginScope
  projectId?: string
  spec: McpSpec
}): Promise<string[]> {
  if (
    !opts ||
    typeof opts !== 'object' ||
    !opts.spec ||
    typeof opts.spec !== 'object' ||
    !Array.isArray(opts.agents) ||
    opts.agents.some((a) => typeof a !== 'string')
  )
    throw new Error('Niepoprawne dane serwera MCP.')
  if (!validName(opts.spec.name)) throw new Error('Nazwa serwera: litery, cyfry, kropka, myślnik lub podkreślenie.')
  if (opts.spec.transport === 'stdio' ? !opts.spec.command?.trim() : !/^https?:\/\//.test(opts.spec.url || ''))
    throw new Error(opts.spec.transport === 'stdio' ? 'Podaj polecenie serwera.' : 'Podaj adres http(s) serwera.')
  const { spec, notes } = safeMcpSpec(opts.spec, opts.scope)
  const cwd = projectPath(opts.projectId)
  if (opts.scope !== 'user' && !cwd)
    throw new Error('Wybierz projekt — ten zakres zapisuje konfigurację w jego katalogu.')
  const done: string[] = []
  await eachSequential(opts.agents, async (agent) => {
    if (agent === 'codex') {
      const file = codexFile()
      const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
      if (text) validateCodexToml(text, file)
      if (sectionHeader(spec.name).test(text.split('\n').find((l) => sectionHeader(spec.name).test(l)) || ''))
        throw new Error(`Codex ma już serwer ${spec.name}.`)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      backupMcpFile(file, 'codex')
      fs.writeFileSync(file, `${text.trimEnd()}${text.trim() ? '\n\n' : ''}${codexSection(spec)}`)
      done.push(`Codex: ${file}`)
      return
    }
    if (agent === 'claude' && resolveAgent('claude')) {
      await claudeCli(
        ['mcp', 'add-json', spec.name, JSON.stringify(mcpConfig('claude', spec)), '--scope', opts.scope],
        cwd
      )
      done.push(`Claude Code (${opts.scope})`)
      return
    }
    const src = jsonSources(cwd).find(
      (s) =>
        s.agent === agent &&
        s.scope === (agent === 'claude' ? opts.scope : opts.scope === 'local' ? 'project' : opts.scope)
    )
    if (!src) return
    editJsoncConfig(src.file, agent, [...src.at, spec.name], { ...mcpConfig(agent, spec), ...agentSafeguards(agent) })
    done.push(`${agent}: ${src.file}`)
  })
  return [...done, ...notes]
}

export async function mcpRemove(opts: { server: McpServer; projectId?: string }): Promise<void> {
  const s = opts.server
  const cwd = projectPath(opts.projectId)
  writeJson(
    'mcp-stash',
    readStash().filter((e) => !e.key.startsWith(stashKey(s)))
  )
  if (!s.enabled && s.agent !== 'codex' && !(s.agent === 'claude' && s.scope === 'project')) return
  if (s.agent === 'codex') {
    const file = codexFile()
    const raw = fs.readFileSync(file, 'utf8')
    validateCodexToml(raw, file)
    backupMcpFile(file, 'codex')
    fs.writeFileSync(file, removeCodexSection(raw, s.name))
    return
  }
  if (s.agent === 'claude' && resolveAgent('claude')) {
    await claudeCli(['mcp', 'remove', s.name, '--scope', s.scope], cwd)
    return
  }
  const src = jsonSources(cwd).find((x) => x.agent === s.agent && x.scope === s.scope && x.file === s.file)
  if (!src) throw new Error('Nie znaleziono pliku konfiguracji tego serwera.')
  editJsoncConfig(src.file, s.agent, [...src.at, s.name], undefined)
}

export const CLAUDE_PARTITION = 'persist:claude'

export function initDesignDownloads(): void {
  session.fromPartition(CLAUDE_PARTITION).on('will-download', (_event, item) => {
    const dir = path.join(app.getPath('downloads'), 'Skribly Design')
    fs.mkdirSync(dir, { recursive: true })
    const parsed = path.parse(item.getFilename() || 'claude-design.zip')
    let target = path.join(dir, parsed.base)
    for (let i = 2; fs.existsSync(target); i++) target = path.join(dir, `${parsed.name} (${i})${parsed.ext}`)
    item.setSavePath(target)
    item.once('done', (_e, state) => {
      if (state !== 'completed') return
      const entry: DesignDownload = { file: target, name: path.basename(target), date: new Date().toISOString() }
      writeJson('design-downloads', [entry, ...readJson<DesignDownload[]>('design-downloads', [])].slice(0, 30))
      emit('design:download', entry)
    })
  })
}

export const designDownloads = (): DesignDownload[] =>
  readJson<DesignDownload[]>('design-downloads', []).filter((d) => fs.existsSync(d.file))

const SKIP = /(^|\/)(__MACOSX|\.DS_Store|node_modules|\.git)(\/|$)/

function extract(source: string, target: string): number {
  let count = 0
  const stat = fs.statSync(source)
  if (stat.isDirectory()) {
    fs.cpSync(source, target, {
      recursive: true,
      filter: (f) => !SKIP.test(path.relative(source, f).replace(/\\/g, '/'))
    })
    const walk = (dir: string): number =>
      fs
        .readdirSync(dir, { withFileTypes: true })
        .reduce((n, e) => n + (e.isDirectory() ? walk(path.join(dir, e.name)) : 1), 0)
    return walk(target)
  }
  if (!/\.zip$/i.test(source)) {
    fs.mkdirSync(target, { recursive: true })
    fs.copyFileSync(source, path.join(target, path.basename(source)))
    return 1
  }
  const entries = Object.entries(unzipSync(new Uint8Array(fs.readFileSync(source)))).filter(
    ([name]) => !name.endsWith('/') && !SKIP.test(name)
  )
  const tops = new Set(entries.map(([name]) => name.split('/')[0]))
  const strip = tops.size === 1 && entries.every(([name]) => name.includes('/')) ? [...tops][0].length + 1 : 0
  for (const [name, data] of entries) {
    const rel = path.normalize(name.slice(strip))
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) continue
    const file = path.join(target, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, data)
    count++
  }
  return count
}

const findEntry = (dir: string): string | undefined => {
  const files: string[] = []
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name)
      if (e.isDirectory()) walk(full)
      else files.push(path.relative(dir, full).replace(/\\/g, '/'))
    }
  }
  walk(dir)
  return (
    files.find((f) => /(^|\/)(handoff|readme|claude|prompt)[^/]*\.md$/i.test(f)) ||
    files.find((f) => /(^|\/)index\.html?$/i.test(f)) ||
    files.find((f) => /\.html?$/i.test(f))
  )
}

export function designPrompt(rel: string, files: number, entry?: string): string {
  return [
    `W ${rel} jest paczka z Claude Design (${files} plików${entry ? `, zacznij od ${entry}` : ''}).`,
    'Wdroż ten projekt w tej aplikacji. Najpierw przejrzyj paczkę i istniejący kod (stos, komponenty, tokeny, routing), wypisz krótki plan i poczekaj na moje „ok”.',
    'Zachowaj kolory, typografię, odstępy, teksty i zasoby z paczki, ale buduj z komponentów i konwencji projektu zamiast kopiować surowy HTML.',
    'Na koniec sprawdź wynik w podglądzie (desktop i telefon) oraz dostępność: kontrast, etykiety, kolejność fokusu. Commit dopiero po mojej zgodzie, bez stopek Co-Authored-By.'
  ].join(' ')
}

export async function designImport(opts: {
  projectId: string
  agent: AgentId
  file?: string
}): Promise<{ dir: string; files: number; terminal: TerminalInfo } | null> {
  const project = getProject(opts.projectId)
  let source = opts.file
  if (!source) {
    const win = BrowserWindow.getFocusedWindow()
    const props: Array<'openFile' | 'openDirectory'> =
      process.platform === 'darwin' ? ['openFile', 'openDirectory'] : ['openFile']
    const options = {
      title: mt('Paczka z Claude Design'),
      properties: props,
      filters: [{ name: 'Claude Design', extensions: ['zip', 'html', 'htm', 'md'] }]
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || !result.filePaths[0]) return null
    source = result.filePaths[0]
  }
  if (!fs.existsSync(source)) throw new Error(`Nie ma pliku ${source}.`)
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
  const name = `${slug(path.parse(source).name) || 'design'}-${stamp}`
  const dir = path.join(project.path, PROJECT_DIR, 'design', name)
  const files = extract(source, dir)
  if (!files) throw new Error('Paczka jest pusta.')
  await excludeLocally(project.path, `${PROJECT_DIR}/`)
  const rel = path.relative(project.path, dir).replace(/\\/g, '/')
  const terminal = await createTerminal({
    kind: opts.agent,
    cwd: project.path,
    projectId: project.id,
    title: `Design · ${path.parse(source).name}`.slice(0, 48),
    prompt: designPrompt(rel, files, findEntry(dir))
  })
  return { dir, files, terminal }
}
