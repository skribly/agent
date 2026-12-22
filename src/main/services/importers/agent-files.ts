/*
 * Importer of what the agents themselves hold in the home folder, offered as extensions with the source file named:
 * global rules (CLAUDE.md, AGENTS.md, GEMINI.md, Cursor rules, Copilot instructions), custom commands as prompts,
 * skills (folders with SKILL.md) and MCP entries of Claude Code, Codex, Cursor, Gemini CLI, OpenCode and Copilot.
 * Files are only read, through files.ts, and a link that leaves the home folder is refused. A text that looks like a
 * secret is masked in the preview and never imported. An MCP entry keeps the NAMES of its environment variables and
 * never their values; a header that is not a "Bearer ${NAME}" reference is dropped, and an address with a credential
 * in it is blocked. The home folder is the one given, never CLAUDE_CONFIG_DIR or CODEX_HOME. An agent file that is
 * absent is skipped, so the list follows what is really installed.
 */
import path from 'node:path'
import { findSecret, MAX_NAME, MAX_TEXT } from '@shared/additions'
import { MASK, type SourceInfo, type SourceItem, type SourceResult } from '@shared/transfer'
import { OutsideHome, insideHome, listDir, readJsonFile, readText } from './files'
import type { ExtensionDraft, Importer, ImporterContext } from './types'
import { mt } from '../transfer/mt'

const SOURCE = 'agent-files'
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const rec = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

interface Found {
  draft: ExtensionDraft
  from: string
  problem?: string
  note?: string
}

const AGENT_NAMES: Record<string, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  gemini: 'Gemini CLI',
  opencode: 'OpenCode',
  copilot: 'Copilot'
}

const nameOf = (raw: string): string => raw.replace(/\.[^.]+$/, '').slice(0, MAX_NAME)

function frontMatter(text: string): { fields: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (!m) return { fields: {}, body: text }
  const fields: Record<string, string> = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line)
    if (kv) fields[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim()
  }
  return { fields, body: text.slice(m[0].length) }
}

function textItem(agent: string, kind: 'rule' | 'prompt', name: string, raw: string, from: string): Found {
  const { fields, body } = frontMatter(raw)
  const text = body.trim()
  const found: Found = {
    draft: {
      kind,
      scope: { kind: 'agent', id: agent },
      name: name || kind,
      description: fields.description?.slice(0, 300),
      text
    },
    from
  }
  if (!text) found.problem = mt('Plik jest pusty.')
  else if (text.length > MAX_TEXT) found.problem = mt('Tekst jest za długi.')
  else if (findSecret(text) || findSecret(name))
    found.problem = mt('Tekst wygląda na sekret. Nie zostanie zaimportowany.')
  return found
}

function geminiPrompt(raw: string): string {
  const m = /^\s*prompt\s*=\s*(?:"""([\s\S]*?)"""|'''([\s\S]*?)'''|"((?:[^"\\]|\\.)*)")/m.exec(raw)
  return (m?.[1] ?? m?.[2] ?? (m?.[3] ?? '').replace(/\\n/g, '\n').replace(/\\"/g, '"')).trim()
}

function mcpFrom(agent: string, name: string, config: Record<string, unknown>, from: string): Found | undefined {
  if (!/^[\w.@ -]{1,80}$/.test(name)) return undefined
  const url = str(config.url) || str(config.httpUrl) || str(config.serverUrl)
  const draft: ExtensionDraft = { kind: 'mcp', scope: { kind: 'agent', id: agent }, name: name.slice(0, MAX_NAME) }
  const env = rec(config.env) ?? rec(config.environment)
  const vars = Object.keys(env ?? {}).filter((k) => ENV_NAME.test(k))
  const notes: string[] = []
  if (url) {
    const type = str(config.type)
    draft.mcp = { transport: type === 'sse' ? 'sse' : 'http', url }
    const auth = str(rec(config.headers)?.Authorization) || str(rec(config.headers)?.authorization)
    const ref = /^Bearer\s+\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(auth)
    if (ref) draft.mcp.bearerTokenEnv = ref[1]
    else if (rec(config.headers) && Object.keys(rec(config.headers) as object).length)
      notes.push(mt('Nagłówki pominięto.'))
    const tokenVar = str(config.bearer_token_env_var)
    if (tokenVar && ENV_NAME.test(tokenVar)) draft.mcp.bearerTokenEnv = tokenVar
  } else {
    const command = Array.isArray(config.command) ? str(config.command[0]) : str(config.command)
    const args = Array.isArray(config.command)
      ? config.command.slice(1).map(String)
      : Array.isArray(config.args)
        ? config.args.map(String)
        : []
    if (!command) return undefined
    draft.mcp = { transport: 'stdio', command, args }
  }
  if (vars.length) {
    draft.mcp.envVars = vars
    notes.push(mt('Wartości zmiennych ({0}) nie są czytane. Zostają same nazwy.', vars.length))
  }
  const found: Found = { draft, from, note: notes.join(' ') || undefined }
  const shown = [draft.mcp.command, ...(draft.mcp.args ?? []), draft.mcp.url].filter(Boolean).join(' ')
  if (findSecret(shown)) found.problem = mt('Polecenie albo adres zawiera sekret. Nie zostanie zaimportowany.')
  return found
}

function codexServers(text: string, from: string): Found[] {
  const out: Found[] = []
  let cur: { name: string; v: Record<string, unknown>; env: string[] } | undefined
  const flush = (): void => {
    if (!cur) return
    const f = mcpFrom('codex', cur.name, { ...cur.v, env: Object.fromEntries(cur.env.map((k) => [k, ''])) }, from)
    if (f) out.push(f)
  }
  let sub = ''
  for (const line of text.split(/\r?\n/)) {
    const h = /^\s*\[(.+?)\]\s*(#.*)?$/.exec(line)
    if (h) {
      const m = /^mcp_servers\.(?:"([^"]+)"|([\w-]+))(?:\.(\w+))?$/.exec(h[1].trim())
      if (m && !m[3]) {
        flush()
        cur = { name: m[1] || m[2], v: {}, env: [] }
        sub = ''
      } else if (m && cur && (m[1] || m[2]) === cur.name) sub = m[3]
      else {
        flush()
        cur = undefined
      }
      continue
    }
    const kv = /^\s*([\w-]+)\s*=\s*(\S[\s\S]*)$/.exec(line)
    if (!cur || !kv) continue
    kv[2] = kv[2].trimEnd()
    if (sub === 'env') cur.env.push(kv[1])
    else if (!sub) {
      const strings = [...kv[2].matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].map((x) => x[1] ?? x[2])
      cur.v[kv[1]] = kv[2].startsWith('[') ? strings : (strings[0] ?? kv[2])
    }
  }
  flush()
  return out
}

function scan(ctx: ImporterContext): { found: Found[]; warnings: string[] } {
  const found: Found[] = []
  const warnings: string[] = []
  const h = ctx.home
  const guard = <T>(file: string, fn: () => T): T | undefined => {
    try {
      return fn()
    } catch (error) {
      warnings.push(
        error instanceof OutsideHome
          ? mt('Odmowa: {0} wskazuje poza folder domowy.', path.basename(file))
          : mt('Nie da się odczytać {0}.', path.basename(file))
      )
      return undefined
    }
  }
  const rule = (agent: string, file: string, name: string): void => {
    const text = guard(file, () => readText(h, file))
    if (text) found.push(textItem(agent, 'rule', name, text, file))
  }
  const folder = (agent: string, dir: string, kind: 'rule' | 'prompt', ext: RegExp): void => {
    for (const entry of guard(dir, () => listDir(h, dir)) ?? []) {
      if (!ext.test(entry)) continue
      const file = path.join(dir, entry)
      const text = guard(file, () => readText(h, file))
      if (!text) continue
      if (entry.endsWith('.toml')) {
        const prompt = geminiPrompt(text)
        if (prompt) found.push(textItem(agent, kind, nameOf(entry), prompt, file))
      } else found.push(textItem(agent, kind, nameOf(entry), text, file))
    }
  }
  const skills = (agent: string, dir: string): void => {
    for (const entry of guard(dir, () => listDir(h, dir)) ?? []) {
      const skillDir = path.join(dir, entry)
      const main = path.join(skillDir, 'SKILL.md')
      const text = guard(main, () => readText(h, main))
      if (!text) continue
      const { fields } = frontMatter(text)
      const draft: ExtensionDraft = {
        kind: 'skill',
        scope: { kind: 'agent', id: agent },
        name: (fields.name || entry).slice(0, MAX_NAME),
        description: fields.description?.slice(0, 300),
        skillFolder: skillDir
      }
      found.push({
        draft,
        from: skillDir,
        problem:
          !insideHome(h, skillDir) || findSecret(text)
            ? mt('Skill zawiera sekret albo wskazuje poza folder domowy.')
            : undefined
      })
    }
  }
  const json = (agent: string, file: string, at: string[], limit?: number): void => {
    const doc = guard(file, () => readJsonFile(h, file, limit))
    let node: unknown = doc
    for (const key of at) node = rec(node)?.[key]
    for (const [name, config] of Object.entries(rec(node) ?? {})) {
      const c = rec(config)
      const f =
        c && mcpFrom(agent, name, agent === 'opencode' && c.type === 'remote' ? { ...c, type: 'http' } : c, file)
      if (f) found.push(f)
    }
  }

  rule('claude', path.join(h, '.claude', 'CLAUDE.md'), 'CLAUDE.md')
  folder('claude', path.join(h, '.claude', 'commands'), 'prompt', /\.md$/)
  skills('claude', path.join(h, '.claude', 'skills'))
  json('claude', path.join(h, '.claude.json'), ['mcpServers'], 10 * 1024 * 1024)

  rule('codex', path.join(h, '.codex', 'AGENTS.md'), 'AGENTS.md')
  folder('codex', path.join(h, '.codex', 'prompts'), 'prompt', /\.md$/)
  skills('codex', path.join(h, '.codex', 'skills'))
  const toml = guard('config.toml', () => readText(h, path.join(h, '.codex', 'config.toml')))
  if (toml) found.push(...codexServers(toml, path.join(h, '.codex', 'config.toml')))

  folder('cursor', path.join(h, '.cursor', 'rules'), 'rule', /\.(mdc|md)$/)
  folder('cursor', path.join(h, '.cursor', 'commands'), 'prompt', /\.md$/)
  json('cursor', path.join(h, '.cursor', 'mcp.json'), ['mcpServers'])

  rule('gemini', path.join(h, '.gemini', 'GEMINI.md'), 'GEMINI.md')
  folder('gemini', path.join(h, '.gemini', 'commands'), 'prompt', /\.toml$/)
  json('gemini', path.join(h, '.gemini', 'settings.json'), ['mcpServers'])

  rule('opencode', path.join(h, '.config', 'opencode', 'AGENTS.md'), 'AGENTS.md')
  for (const dir of ['command', 'commands'])
    folder('opencode', path.join(h, '.config', 'opencode', dir), 'prompt', /\.md$/)
  skills('opencode', path.join(h, '.config', 'opencode', 'skill'))
  json('opencode', path.join(h, '.config', 'opencode', 'opencode.json'), ['mcp'])

  rule('copilot', path.join(h, '.copilot', 'copilot-instructions.md'), 'copilot-instructions.md')
  json('copilot', path.join(h, '.copilot', 'mcp-config.json'), ['mcpServers'])

  const seen = new Set<string>()
  return {
    found: found.filter((f) => {
      const key = `${f.draft.scope.id}|${f.draft.kind}|${f.draft.name}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }),
    warnings
  }
}

const itemId = (f: Found): string => `ext:${f.draft.scope.id}:${f.draft.kind}:${f.draft.name}`

const kindLabel = (kind: ExtensionDraft['kind']): string =>
  kind === 'rule' ? mt('reguła') : kind === 'prompt' ? mt('prompt') : kind === 'skill' ? mt('skill') : mt('serwer MCP')

function itemOf(ctx: ImporterContext, f: Found): SourceItem {
  const { draft } = f
  const exists = ctx.sink.hasExtension(draft.kind, draft.name, draft.scope.id)
  const first = (draft.text ?? '').split('\n').find((l) => l.trim()) ?? ''
  const shown =
    draft.kind === 'mcp'
      ? [draft.mcp?.command, ...(draft.mcp?.args ?? []), draft.mcp?.url].filter(Boolean).join(' ')
      : draft.kind === 'skill'
        ? (draft.description ?? '')
        : first
  return {
    id: itemId(f),
    kind: 'extension',
    label: `${draft.name} (${kindLabel(draft.kind)}, ${AGENT_NAMES[draft.scope.id]})`,
    detail: f.problem ? MASK : shown.slice(0, 120),
    from: f.from,
    status: f.problem ? 'blocked' : exists ? 'exists' : 'new',
    note: f.problem ?? f.note
  }
}

export const agentFiles: Importer = {
  id: SOURCE,
  get name() {
    return mt('Agenci (reguły, polecenia, skille, MCP)')
  },
  detect(ctx): SourceInfo {
    const { found } = scan(ctx)
    return {
      id: SOURCE,
      name: this.name,
      found: found.length > 0,
      detail: found.length ? mt('Znaleziono {0}.', found.length) : mt('Nie znaleziono plików agentów.')
    }
  },
  preview(ctx) {
    const { found, warnings } = scan(ctx)
    return { items: found.map((f) => itemOf(ctx, f)), warnings }
  },
  apply(ctx, ids): SourceResult {
    const out: SourceResult = { projects: 0, presets: 0, extensions: 0, skipped: [] }
    const { found } = scan(ctx)
    for (const id of ids) {
      const f = found.find((x) => itemId(x) === id)
      if (!f || itemOf(ctx, f).status !== 'new') {
        out.skipped.push(id)
        continue
      }
      try {
        ctx.sink.addExtension(f.draft, f.from)
        out.extensions++
      } catch (error) {
        out.skipped.push(`${id}: ${(error as Error).message}`)
      }
    }
    return out
  }
}
