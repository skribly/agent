/*
 * The agent guard: which dangerous commands always ask, which groups of commands an agent may run without asking, and
 * the rule entries these become for each agent (Claude Code, Codex, OpenCode). The module is pure: it also holds the
 * merge of Skribly's entries into an agent's configuration object and the removal of exactly those entries.
 *
 * An entry is one array item (no key) or one object member (a key) at a path of the configuration. Skribly records the
 * entries it really added; a rule that the person already had is never recorded, so it is never changed or removed. The
 * dangerous "ask" rules are always part of an agent's entries, whatever groups are ticked, and they sit where they win
 * over the allow rules (Claude Code: ask beats allow; Codex: prompt beats allow; OpenCode: the last matching rule wins,
 * so allow entries go first and ask entries last). The catalogue of dangerous commands lives in
 * resources/hooks/guard-classify.mjs, which the pre-tool hook of Claude Code runs too.
 */
import { DANGER_GROUPS, ruleTokens } from '../../resources/hooks/guard-classify.mjs'

export { classifyCommand } from '../../resources/hooks/guard-classify.mjs'

export type GuardAgent = 'claude' | 'codex' | 'opencode'
export type GuardPreset = 'read' | 'edit' | 'git' | 'push' | 'build' | 'all'

export const GUARD_AGENTS: GuardAgent[] = ['claude', 'codex', 'opencode']
export const GUARD_PRESETS: GuardPreset[] = ['read', 'edit', 'git', 'push', 'build', 'all']

export interface AgentGuardSettings {
  enabled: boolean
  agents: GuardAgent[]
  groups: Record<GuardAgent, GuardPreset[]>
}

export const DEFAULT_AGENT_GUARD: AgentGuardSettings = {
  enabled: false,
  agents: [],
  groups: { claude: [], codex: [], opencode: [] }
}

export interface AgentGuardDraft {
  agents: GuardAgent[]
  groups: Record<GuardAgent, GuardPreset[]>
}

export interface GuardEntry {
  path: string[]
  key?: string
  value: unknown
  at?: 'start'
}

export interface GuardSkip {
  entry: GuardEntry
  reason: 'exists' | 'conflict'
}

export interface GuardPlan {
  remove: GuardEntry[]
  add: GuardEntry[]
  skipped: GuardSkip[]
  owned: GuardEntry[]
}

export interface AgentGuardAgentState {
  id: GuardAgent
  name: string
  file: string
  fileExists: boolean
  agentFound: boolean
  experimental: boolean
  installed: boolean
  groups: GuardPreset[]
  entries: number
  hook: 'installed' | 'node-missing' | 'none' | 'unsupported'
  presets: GuardPreset[]
}

export interface AgentGuardState {
  enabled: boolean
  nodeAvailable: boolean
  agents: AgentGuardAgentState[]
  unsupported: string[]
}

export interface AgentGuardFilePreview {
  agent: GuardAgent
  name: string
  file: string
  exists: boolean
  backup: boolean
  deleteFile: boolean
  add: string[]
  remove: string[]
  skipped: string[]
  extraFiles: string[]
}

export interface AgentGuardPreview {
  files: AgentGuardFilePreview[]
  nodeAvailable: boolean
  notes: string[]
}

export const GUARD_AGENT_NAMES: Record<GuardAgent, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode'
}

export const GUARD_UNSUPPORTED = ['Cursor', 'Gemini CLI', 'Aider', 'Copilot CLI']

export const GUARD_PRESET_INFO: Record<GuardPreset, { title: string; text: string }> = {
  read: { title: 'Odczyt i szukanie', text: 'ls, cat, head, tail, grep, rg, wc, pwd, tree i odczyt plików.' },
  edit: { title: 'Edycja plików', text: 'Edit, Write i inne narzędzia zmieniające pliki projektu.' },
  git: {
    title: 'Git',
    text: 'status, diff, log, show, branch, add, commit, checkout, switch, stash, fetch, pull, merge.'
  },
  push: { title: 'Wysyłanie (git push)', text: 'git push bez wymuszania. Force push zawsze pyta.' },
  build: {
    title: 'Budowanie i testy',
    text: 'npm / pnpm / yarn / bun (test, run, install), cargo, go, make, pytest, tsc, dotnet.'
  },
  all: { title: 'Wszystko', text: 'Każde polecenie i edycja bez pytania. Groźne polecenia nadal pytają.' }
}

export const DANGER_INFO: Record<string, { title: string; text: string }> = {
  delete: { title: 'Usuwanie plików', text: 'rm, rmdir, unlink, shred, git rm, find -delete.' },
  'git-discard': {
    title: 'Porzucanie zmian w git',
    text: 'git reset --hard, git clean, git checkout -- , git restore, git stash drop, git branch -D.'
  },
  history: {
    title: 'Przepisywanie historii',
    text: 'git push --force, git rebase, git commit --amend, filter-branch, reflog expire.'
  },
  database: {
    title: 'Czyszczenie baz danych',
    text: 'dropdb, redis-cli flushall, prisma migrate reset, DROP / TRUNCATE.'
  },
  containers: {
    title: 'Usuwanie kontenerów i wolumenów',
    text: 'docker rm, docker volume rm, docker system prune, compose down, kubectl delete.'
  },
  kill: { title: 'Zabijanie procesów', text: 'kill, killall, pkill, taskkill.' },
  publish: { title: 'Publikowanie pakietów', text: 'npm publish, cargo publish, twine upload, gh release create.' },
  sudo: { title: 'sudo i uprawnienia', text: 'sudo, su, doas, chmod -R, chown -R.' },
  'pipe-shell': { title: 'Skrypt z sieci do powłoki', text: 'curl … | sh, wget … | bash, bash <(curl …).' },
  'script-delete': {
    title: 'Usuwanie z wnętrza skryptów',
    text: 'python -c z os.remove / shutil.rmtree, node -e z fs.rmSync, polecenia w heredoc.'
  }
}

export const DANGER_IDS: string[] = DANGER_GROUPS.map((g) => g.id)

export const GUARD_PRESETS_BY_AGENT: Record<GuardAgent, GuardPreset[]> = {
  claude: ['read', 'edit', 'git', 'push', 'build', 'all'],
  codex: ['read', 'git', 'push', 'build', 'all'],
  opencode: ['read', 'edit', 'git', 'push', 'build', 'all']
}

const READ_CMDS = ['ls', 'cat', 'head', 'tail', 'wc', 'pwd', 'tree', 'which', 'stat', 'file', 'du', 'df', 'grep', 'rg']
const GIT_SUBS = [
  'status',
  'diff',
  'log',
  'show',
  'branch',
  'add',
  'commit',
  'checkout',
  'switch',
  'stash',
  'fetch',
  'pull',
  'merge',
  'blame',
  'rev-parse',
  'remote'
]
const BUILD_CMDS: string[][] = [
  ['npm', 'test'],
  ['npm', 'run'],
  ['npm', 'ci'],
  ['npm', 'install'],
  ['pnpm', 'test'],
  ['pnpm', 'run'],
  ['pnpm', 'install'],
  ['yarn', 'test'],
  ['yarn', 'run'],
  ['yarn', 'install'],
  ['bun', 'test'],
  ['bun', 'run'],
  ['bun', 'install'],
  ['npx', 'vitest'],
  ['npx', 'tsc'],
  ['npx', 'eslint'],
  ['npx', 'prettier'],
  ['tsc'],
  ['cargo', 'build'],
  ['cargo', 'test'],
  ['cargo', 'check'],
  ['cargo', 'clippy'],
  ['cargo', 'fmt'],
  ['go', 'build'],
  ['go', 'test'],
  ['go', 'vet'],
  ['make'],
  ['pytest'],
  ['python', '-m', 'pytest'],
  ['python3', '-m', 'pytest'],
  ['dotnet', 'build'],
  ['dotnet', 'test']
]

const ALL_COMMAND_PRESETS: GuardPreset[] = ['read', 'git', 'push', 'build']

function commandPrefixes(group: GuardPreset): string[][] {
  if (group === 'read') return READ_CMDS.map((c) => [c])
  if (group === 'git') return GIT_SUBS.map((s) => ['git', s])
  if (group === 'push') return [['git', 'push']]
  if (group === 'build') return BUILD_CMDS
  return []
}

export function dangerPrefixes(): string[][] {
  const seen = new Set<string>()
  const out: string[][] = []
  for (const group of DANGER_GROUPS)
    for (const rule of group.rules)
      for (const tokens of ruleTokens(rule)) {
        const key = tokens.join('\u0000')
        if (!seen.has(key)) {
          seen.add(key)
          out.push(tokens)
        }
      }
  return out
}

export function dangerRuleCount(): number {
  return dangerPrefixes().length
}

const unique = <T>(list: T[]): T[] => [...new Set(list)]

export function normalizePresets(agent: GuardAgent, groups: unknown): GuardPreset[] {
  const allowed = GUARD_PRESETS_BY_AGENT[agent]
  const list = Array.isArray(groups) ? groups.filter((g): g is GuardPreset => allowed.includes(g as GuardPreset)) : []
  return unique(list)
}

export function normalizeGuardSettings(raw: unknown): AgentGuardSettings {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<AgentGuardSettings>
  const agents = Array.isArray(value.agents) ? unique(value.agents.filter((a) => GUARD_AGENTS.includes(a))) : []
  const groups = { claude: [], codex: [], opencode: [] } as Record<GuardAgent, GuardPreset[]>
  for (const agent of GUARD_AGENTS) groups[agent] = normalizePresets(agent, value.groups?.[agent])
  return { enabled: value.enabled === true, agents, groups }
}

export function effectivePresets(agent: GuardAgent, groups: GuardPreset[]): GuardPreset[] {
  const list = normalizePresets(agent, groups)
  if (!list.includes('all')) return list
  const base: GuardPreset[] = agent === 'codex' ? ALL_COMMAND_PRESETS : [...ALL_COMMAND_PRESETS, 'edit']
  return unique([...list, ...base])
}

const bash = (tokens: string[]): string => `Bash(${tokens.join(' ')}:*)`
const bashExact = (tokens: string[]): string => `Bash(${tokens.join(' ')})`

const startsWith = (list: string[], head: string[]): boolean => head.every((t, i) => list[i] === t)

export function overlapsDanger(tokens: string[]): boolean {
  return DANGER_GROUPS.some((g) => g.rules.some((r) => startsWith(tokens, r.p) || startsWith(r.p, tokens)))
}

const SAFE_PUSH_EXACT: string[][] = [
  ['git', 'push'],
  ['git', 'push', 'origin'],
  ['git', 'push', 'origin', 'HEAD'],
  ['git', 'push', '-u', 'origin', 'HEAD']
]

export function guardWarnings(agent: GuardAgent, groups: GuardPreset[], hookAvailable: boolean): string[] {
  const presets = effectivePresets(agent, groups)
  const out: string[] = []
  const overlapping = presets.some((g) => commandPrefixes(g).some(overlapsDanger))
  if (agent === 'claude' && overlapping)
    out.push(
      'Claude Code: git push, commit, branch, checkout i stash dostają tylko dokładne reguły (bez argumentów), bo reguły prefiksowe nie odróżnią ich od wersji z --force, --amend czy -D.'
    )
  if (agent === 'claude' && groups.includes('all') && !hookAvailable)
    out.push('Claude Code: „Wszystko” wymaga haka (node w PATH), więc bez niego zostaje pominięte.')
  if (agent === 'codex' && overlapping)
    out.push(
      'Codex: git push, commit, branch, checkout i stash nie dostają reguły „bez pytania”, bo reguły Codexa nie odróżnią ich od wersji z --force, --amend czy -D.'
    )
  return out
}

export function claudeEntries(groups: GuardPreset[], hookCommand?: string): GuardEntry[] {
  const presets = effectivePresets('claude', groups)
  const allow: string[] = []
  if (presets.includes('read')) allow.push('Read', 'Glob', 'Grep')
  if (presets.includes('edit')) allow.push('Edit', 'Write', 'MultiEdit', 'NotebookEdit')
  for (const g of presets)
    for (const p of commandPrefixes(g)) {
      if (!overlapsDanger(p)) allow.push(bash(p))
      else if (g !== 'push') allow.push(bashExact(p))
    }
  if (presets.includes('push')) for (const p of SAFE_PUSH_EXACT) allow.push(bashExact(p))
  if (presets.includes('all') && hookCommand) allow.push('Bash')
  const entries: GuardEntry[] = unique(allow).map((value) => ({ path: ['permissions', 'allow'], value }))
  for (const tokens of dangerPrefixes()) entries.push({ path: ['permissions', 'ask'], value: bash(tokens) })
  if (hookCommand)
    entries.push({
      path: ['hooks', 'PreToolUse'],
      value: { matcher: 'Bash', hooks: [{ type: 'command', command: hookCommand }] }
    })
  return entries
}

const openCodePatterns = (tokens: string[]): string[] => [tokens.join(' '), `${tokens.join(' ')} *`]

function flagPatterns(base: string[], flag: string): string[] {
  const head = base.join(' ')
  if (flag.startsWith('--') || flag.length > 2) return [`${head} *${flag}*`]
  return [`${head} ${flag}`, `${head} ${flag} *`, `${head} * ${flag}`, `${head} * ${flag} *`]
}

export function openCodeEntries(groups: GuardPreset[]): GuardEntry[] {
  const presets = effectivePresets('opencode', groups)
  const entries: GuardEntry[] = []
  if (presets.includes('all')) entries.push({ path: ['permission', 'bash'], key: '*', value: 'allow', at: 'start' })
  for (const g of presets)
    for (const p of commandPrefixes(g))
      for (const key of openCodePatterns(p))
        entries.push({ path: ['permission', 'bash'], key, value: 'allow', at: 'start' })
  if (presets.includes('edit')) entries.push({ path: ['permission'], key: 'edit', value: 'allow', at: 'start' })
  const seen = new Set<string>()
  for (const group of DANGER_GROUPS)
    for (const rule of group.rules) {
      const lists = rule.any ? rule.any.map((f) => flagPatterns(rule.p, f)) : [openCodePatterns(rule.p)]
      for (const keys of lists)
        for (const key of keys)
          if (!seen.has(key)) {
            seen.add(key)
            entries.push({ path: ['permission', 'bash'], key, value: 'ask' })
          }
    }
  const pushGlobs = ['-*f*', '-*d*', '--f*', '--d*', '--m*', '--p*', ':*', '+*']
  for (const key of pushGlobs.flatMap((g) => [`git push ${g}`, `git push * ${g}`]))
    entries.push({ path: ['permission', 'bash'], key, value: 'ask' })
  const byKey = new Map<string, GuardEntry>()
  for (const e of entries) byKey.set(`${e.path.join('.')}|${e.key}`, e)
  return [...byKey.values()]
}

const quote = (t: string): string => JSON.stringify(t)

const codexRule = (tokens: string[], decision: 'allow' | 'prompt', why: string): string =>
  `prefix_rule(pattern = [${tokens.map(quote).join(', ')}], decision = "${decision}", justification = ${quote(why)})`

export function codexRules(groups: GuardPreset[]): string {
  const presets = effectivePresets('codex', groups)
  const lines = [
    '# Written by Skribly Agent (Settings, Agent guard). This whole file belongs to Skribly and is removed with it.',
    '# Dangerous commands always prompt; the allow rules below come from the groups ticked in Skribly.'
  ]
  for (const g of presets)
    for (const p of commandPrefixes(g)) if (!overlapsDanger(p)) lines.push(codexRule(p, 'allow', `Skribly group: ${g}`))
  for (const p of dangerPrefixes()) lines.push(codexRule(p, 'prompt', 'Skribly: dangerous command, always ask'))
  return `${lines.join('\n')}\n`
}

export const sameValue = (a: unknown, b: unknown): boolean =>
  JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b))

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .toSorted(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, sortKeys(v)])
    )
  return value
}

export const entryId = (e: GuardEntry): string => JSON.stringify([e.path, e.key ?? null, sortKeys(e.value)])

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

type Found = { kind: 'missing' } | { kind: 'conflict' } | { kind: 'ok'; value: unknown }

function lookup(config: unknown, path: string[]): Found {
  let cur: unknown = config
  for (const part of path) {
    if (!isObject(cur)) return { kind: 'conflict' }
    if (!(part in cur)) return { kind: 'missing' }
    cur = cur[part]
  }
  return { kind: 'ok', value: cur }
}

function present(config: unknown, entry: GuardEntry): 'equal' | 'other' | 'missing' | 'conflict' {
  const at = lookup(config, entry.path)
  if (at.kind === 'conflict') return 'conflict'
  if (at.kind === 'missing') return 'missing'
  if (entry.key === undefined) {
    if (!Array.isArray(at.value)) return 'conflict'
    return at.value.some((v) => sameValue(v, entry.value)) ? 'equal' : 'missing'
  }
  if (!isObject(at.value)) return 'conflict'
  if (!(entry.key in at.value)) return 'missing'
  return sameValue(at.value[entry.key], entry.value) ? 'equal' : 'other'
}

export function planMerge(config: unknown, previous: GuardEntry[], next: GuardEntry[]): GuardPlan {
  const nextIds = new Set(next.map(entryId))
  const prevIds = new Set(previous.map(entryId))
  const plan: GuardPlan = { remove: [], add: [], skipped: [], owned: [] }
  for (const entry of previous) {
    const state = present(config, entry)
    if (state !== 'equal') continue
    if (nextIds.has(entryId(entry))) plan.owned.push(entry)
    else plan.remove.push(entry)
  }
  const seen = new Set<string>()
  for (const entry of next) {
    const id = entryId(entry)
    if (seen.has(id)) continue
    seen.add(id)
    if (prevIds.has(id) && present(config, entry) === 'equal') continue
    const state = present(config, entry)
    if (state === 'missing') {
      plan.add.push(entry)
      plan.owned.push(entry)
    } else plan.skipped.push({ entry, reason: state === 'conflict' ? 'conflict' : 'exists' })
  }
  return plan
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function containerAt(root: Record<string, unknown>, path: string[], create: boolean): unknown {
  let cur: Record<string, unknown> = root
  for (let i = 0; i < path.length; i++) {
    const part = path[i]
    if (!(part in cur)) {
      if (!create) return undefined
      cur[part] = {}
    }
    const next = cur[part]
    if (i === path.length - 1) return next
    if (!isObject(next)) return undefined
    cur = next
  }
  return cur
}

function pruneEmpty(root: Record<string, unknown>, path: string[]): void {
  for (let depth = path.length; depth > 0; depth--) {
    const parentPath = path.slice(0, depth - 1)
    const parent = depth === 1 ? root : containerAt(root, parentPath, false)
    if (!isObject(parent)) return
    const child = parent[path[depth - 1]]
    const empty = Array.isArray(child) ? child.length === 0 : isObject(child) && Object.keys(child).length === 0
    if (!empty) return
    delete parent[path[depth - 1]]
  }
}

export function applyPlan(config: Record<string, unknown>, plan: GuardPlan): Record<string, unknown> {
  const root = clone(config)
  for (const entry of plan.remove) {
    const box = containerAt(root, entry.path, false)
    if (entry.key === undefined && Array.isArray(box)) {
      const at = box.findIndex((v) => sameValue(v, entry.value))
      if (at >= 0) box.splice(at, 1)
    } else if (entry.key !== undefined && isObject(box) && sameValue(box[entry.key], entry.value)) delete box[entry.key]
    pruneEmpty(root, entry.path)
  }
  const starts: GuardEntry[] = []
  for (const entry of plan.add) {
    if (entry.key === undefined) {
      const parent = containerAt(root, entry.path.slice(0, -1), true)
      const last = entry.path[entry.path.length - 1]
      if (!isObject(parent)) continue
      if (!Array.isArray(parent[last])) parent[last] = []
      ;(parent[last] as unknown[]).push(clone(entry.value))
    } else if (entry.at === 'start') starts.push(entry)
    else {
      const box = containerAt(root, entry.path, true)
      if (isObject(box)) box[entry.key] = clone(entry.value)
    }
  }
  const groups = new Map<string, GuardEntry[]>()
  for (const entry of starts)
    groups.set(entry.path.join('\u0000'), [...(groups.get(entry.path.join('\u0000')) || []), entry])
  for (const list of groups.values()) {
    const box = containerAt(root, list[0].path, true)
    if (!isObject(box)) continue
    const old = { ...box }
    for (const key of Object.keys(box)) delete box[key]
    for (const e of list) box[e.key as string] = clone(e.value)
    Object.assign(box, old)
  }
  return root
}

export function describeEntry(entry: GuardEntry): string {
  const where = entry.path.join('.')
  return entry.key === undefined
    ? `${where} += ${JSON.stringify(entry.value)}`
    : `${where}[${JSON.stringify(entry.key)}] = ${JSON.stringify(entry.value)}`
}

export function desiredEntries(agent: GuardAgent, groups: GuardPreset[], hookCommand?: string): GuardEntry[] {
  if (agent === 'claude') return claudeEntries(groups, hookCommand)
  if (agent === 'opencode') return openCodeEntries(groups)
  return []
}
