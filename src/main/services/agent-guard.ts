/*
 * The IO of the agent guard: it writes Skribly's rules into the configuration of other agents and takes exactly those
 * rules out again. Everything the person has to know is in .docs/how-to/agent-guard.md. Nothing here runs until the
 * person confirms the preview in Settings; the service takes every path and the storage as arguments, so tests run on
 * temporary folders.
 *
 * Files: Claude Code settings.json (permissions.ask, permissions.allow and one PreToolUse hook), the Codex rules file
 * rules/skribly.rules (owned by Skribly as a whole) and the OpenCode opencode.json (permission.bash and permission.edit).
 * A JSON file is edited in place with jsonc-parser, so comments, formatting and unrelated keys stay. The first change
 * to a file is preceded by a copy in backups/agent-guard of the data folder, readable by its owner only because an
 * agent's settings can hold keys. The Codex file is removed only while it still starts with Skribly's mark. The ledger agent-guard.json records, per
 * file, the entries that Skribly really added; an entry the person already had is never recorded and never touched.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { applyEdits, modify, parse, type FormattingOptions, type ParseError } from 'jsonc-parser'
import {
  DEFAULT_AGENT_GUARD,
  GUARD_AGENTS,
  GUARD_AGENT_NAMES,
  GUARD_PRESETS_BY_AGENT,
  GUARD_UNSUPPORTED,
  applyPlan,
  codexRules,
  dangerPrefixes,
  desiredEntries,
  guardWarnings,
  describeEntry,
  effectivePresets,
  normalizeGuardSettings,
  normalizePresets,
  planMerge,
  sameValue,
  type AgentGuardAgentState,
  type AgentGuardDraft,
  type AgentGuardFilePreview,
  type AgentGuardPreview,
  type AgentGuardState,
  type GuardAgent,
  type GuardEntry,
  type GuardPlan,
  type GuardPreset
} from '@shared/agent-guard'

export interface LedgerFile {
  file: string
  created: boolean
  groups: GuardPreset[]
  entries: GuardEntry[]
  owned: boolean
  hookDir?: string
  backup?: string
  at: string
}

export interface GuardLedger {
  version: 1
  files: Partial<Record<GuardAgent, LedgerFile>>
}

export interface GuardEnv {
  home: string
  env: Record<string, string | undefined>
  dataDir: string
  hooksSource: string
  now: () => Date
  nodeAvailable: () => boolean
  ledger: { load(): GuardLedger; save(ledger: GuardLedger): void }
}

const HOOK_FILES = ['guard-classify.mjs', 'skribly-guard.mjs']
const CODEX_MARK = '# Written by Skribly Agent'

export const emptyLedger = (): GuardLedger => ({ version: 1, files: {} })

export function agentFile(agent: GuardAgent, g: Pick<GuardEnv, 'home' | 'env'>): string {
  if (agent === 'claude') return path.join(g.env.CLAUDE_CONFIG_DIR || path.join(g.home, '.claude'), 'settings.json')
  if (agent === 'codex') return path.join(g.env.CODEX_HOME || path.join(g.home, '.codex'), 'rules', 'skribly.rules')
  const dir = path.join(g.env.XDG_CONFIG_HOME || path.join(g.home, '.config'), 'opencode')
  const plain = path.join(dir, 'opencode.json')
  const commented = path.join(dir, 'opencode.jsonc')
  return !fs.existsSync(plain) && fs.existsSync(commented) ? commented : plain
}

const agentDir = (agent: GuardAgent, g: Pick<GuardEnv, 'home' | 'env'>): string =>
  agent === 'codex' ? path.dirname(path.dirname(agentFile(agent, g))) : path.dirname(agentFile(agent, g))

export const hooksDir = (g: Pick<GuardEnv, 'dataDir'>): string => path.join(g.dataDir, 'agent-guard', 'hooks')

export const hookCommandFor = (g: Pick<GuardEnv, 'dataDir'>): string =>
  `node "${path.join(hooksDir(g), 'skribly-guard.mjs')}"`

export function nodeOnPath(env: Record<string, string | undefined>): boolean {
  const names = process.platform === 'win32' ? ['node.exe', 'node.cmd'] : ['node']
  for (const dir of (env.PATH || env.Path || '').split(path.delimiter).filter(Boolean))
    for (const name of names)
      try {
        fs.accessSync(path.join(dir, name), fs.constants.X_OK)
        return true
      } catch {}
  return false
}

const realTarget = (file: string): string => {
  try {
    return fs.realpathSync(file)
  } catch {
    return file
  }
}

export function writeText(file: string, text: string): void {
  const target = realTarget(file)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  let mode: number | undefined
  try {
    mode = fs.statSync(target).mode & 0o777
  } catch {}
  const tmp = `${target}.skribly-${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  try {
    fs.writeFileSync(tmp, text, { flag: 'wx' })
    if (mode !== undefined) fs.chmodSync(tmp, mode)
    fs.renameSync(tmp, target)
  } catch (error) {
    fs.rmSync(tmp, { force: true })
    throw error
  }
}

export function formatting(text: string): FormattingOptions {
  const tab = /^\t/m.test(text)
  const width = /^( +)\S/m.exec(text)?.[1].length || 2
  return { insertSpaces: !tab, tabSize: tab ? 1 : width, eol: text.includes('\r\n') ? '\r\n' : '\n' }
}

export function parseConfig(text: string, file: string): Record<string, unknown> {
  if (!text.trim()) return {}
  const errors: ParseError[] = []
  const value = parse(text, errors, { allowTrailingComma: true })
  if (errors.length || !value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`Plik ${file} nie jest poprawnym JSON-em, więc Skribly go nie zmienia.`)
  return value as Record<string, unknown>
}

const valueAt = (config: unknown, p: string[]): unknown => {
  let cur = config
  for (const part of p) {
    if (!cur || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur
}

export function applyTextPlan(source: string, steps: GuardPlan): string {
  let text = source.trim() ? source : '{}\n'
  const fmt = formatting(text)
  const edit = (path_: Array<string | number>, value: unknown, extra: Record<string, unknown> = {}): void => {
    text = applyEdits(text, modify(text, path_, value, { formattingOptions: fmt, ...extra }))
  }
  const cfg = (): unknown => parse(text, [], { allowTrailingComma: true })
  for (const entry of steps.remove) {
    const box = valueAt(cfg(), entry.path)
    if (entry.key === undefined && Array.isArray(box)) {
      const at = box.findIndex((v) => sameValue(v, entry.value))
      if (at >= 0) edit([...entry.path, at], undefined)
    } else if (entry.key !== undefined && box && typeof box === 'object') {
      if (sameValue((box as Record<string, unknown>)[entry.key], entry.value))
        edit([...entry.path, entry.key], undefined)
    }
  }
  const touched = new Map<string, string[]>()
  for (const entry of steps.remove) touched.set(entry.path.join('\u0000'), entry.path)
  for (const p of touched.values())
    for (let depth = p.length; depth > 0; depth--) {
      const v = valueAt(cfg(), p.slice(0, depth))
      const empty = Array.isArray(v)
        ? v.length === 0
        : !!v && typeof v === 'object' && Object.keys(v as object).length === 0
      if (!empty) break
      edit(p.slice(0, depth), undefined)
    }
  const starts = new Map<string, number>()
  for (const entry of steps.add) {
    if (entry.key === undefined) {
      const box = valueAt(cfg(), entry.path)
      if (Array.isArray(box)) edit([...entry.path, box.length], entry.value, { isArrayInsertion: true })
      else edit(entry.path, [entry.value])
    } else if (entry.at === 'start') {
      const id = entry.path.join('\u0000')
      const n = starts.get(id) || 0
      starts.set(id, n + 1)
      edit([...entry.path, entry.key], entry.value, { getInsertionIndex: () => n })
    } else edit([...entry.path, entry.key], entry.value)
  }
  return text.endsWith('\n') ? text : `${text}\n`
}

const readIfExists = (file: string): string | undefined => {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

export function backupFile(g: GuardEnv, agent: GuardAgent, file: string): string | undefined {
  if (!fs.existsSync(file)) return undefined
  const dir = path.join(g.dataDir, 'backups', 'agent-guard')
  fs.mkdirSync(dir, { recursive: true })
  const stamp = g.now().toISOString().replace(/[:.]/g, '-')
  const ext = path.extname(file) || '.txt'
  const target = path.join(dir, `${agent}-${stamp}${ext}`)
  fs.copyFileSync(realTarget(file), target)
  fs.chmodSync(target, 0o600)
  return target
}

function installHook(g: GuardEnv): void {
  const dir = hooksDir(g)
  fs.mkdirSync(dir, { recursive: true })
  for (const name of HOOK_FILES) fs.copyFileSync(path.join(g.hooksSource, name), path.join(dir, name))
}

function removeHook(g: GuardEnv): void {
  for (const name of HOOK_FILES) fs.rmSync(path.join(hooksDir(g), name), { force: true })
  try {
    fs.rmdirSync(hooksDir(g))
    fs.rmdirSync(path.dirname(hooksDir(g)))
  } catch {}
}

interface Work {
  preview: AgentGuardFilePreview
  commit(): void
}

function jsonWork(g: GuardEnv, agent: GuardAgent, groups: GuardPreset[] | undefined): Work {
  const ledger = g.ledger.load()
  const record = ledger.files[agent]
  const file = record?.file || agentFile(agent, g)
  const source = readIfExists(file)
  const config = parseConfig(source || '', file)
  const nodeOk = g.nodeAvailable()
  const hookCommand = agent === 'claude' && nodeOk ? hookCommandFor(g) : undefined
  const next = groups ? desiredEntries(agent, groups, hookCommand) : []
  const plan = planMerge(config, record?.entries || [], next)
  const after = applyTextPlan(source || '', plan)
  const merged = applyPlan(config, plan)
  const mergedEmpty = Object.keys(merged).length === 0
  const wasCreated = record ? record.created : source === undefined
  const deleteFile = !groups && wasCreated && mergedEmpty && source !== undefined
  const preview: AgentGuardFilePreview = {
    agent,
    name: GUARD_AGENT_NAMES[agent],
    file,
    exists: source !== undefined,
    backup: !record && source !== undefined && plan.add.length > 0,
    deleteFile,
    add: plan.add.map(describeEntry),
    remove: plan.remove.map(describeEntry),
    skipped: plan.skipped.map((s) => describeEntry(s.entry)),
    extraFiles: groups && hookCommand ? [path.join(hooksDir(g), 'skribly-guard.mjs')] : []
  }
  return {
    preview,
    commit() {
      const led = g.ledger.load()
      const entries = plan.owned
      const hookNow = entries.some((e) => e.path[0] === 'hooks')
      if (!groups) {
        if (deleteFile) fs.rmSync(realTarget(file), { force: true })
        else if (plan.remove.length) writeText(file, after)
        delete led.files[agent]
        g.ledger.save(led)
        if (agent === 'claude') removeHook(g)
        return
      }
      const backup = record?.backup || backupFile(g, agent, file)
      led.files[agent] = {
        file,
        created: wasCreated,
        groups: normalizePresets(agent, groups),
        entries: [...entries, ...plan.remove],
        owned: false,
        hookDir: hookNow ? hooksDir(g) : undefined,
        backup,
        at: record?.at || g.now().toISOString()
      }
      g.ledger.save(led)
      if (agent === 'claude' && hookNow) installHook(g)
      if (agent === 'claude' && !hookNow) removeHook(g)
      if (plan.add.length || plan.remove.length) writeText(file, after)
      const written = led.files[agent]
      if (written) led.files[agent] = { ...written, entries }
      g.ledger.save(led)
    }
  }
}

function codexWork(g: GuardEnv, agent: GuardAgent, groups: GuardPreset[] | undefined): Work {
  const ledger = g.ledger.load()
  const record = ledger.files[agent]
  const file = record?.file || agentFile(agent, g)
  const source = readIfExists(file)
  const ours = source !== undefined && source.startsWith(CODEX_MARK)
  if (source !== undefined && !ours && groups)
    throw new Error(`Plik ${file} już istnieje i nie pochodzi od Skribly, więc go nie nadpisuję.`)
  const text = groups ? codexRules(groups) : ''
  const rules = text.split('\n').filter((l) => l.startsWith('prefix_rule'))
  const preview: AgentGuardFilePreview = {
    agent,
    name: GUARD_AGENT_NAMES[agent],
    file,
    exists: source !== undefined,
    backup: false,
    deleteFile: !groups && ours,
    add:
      groups && text !== source
        ? rules.map((r) => r.replace(/^prefix_rule\(pattern = /, '').replace(/, justification.*$/, ''))
        : [],
    remove: !groups && ours ? ['cały plik (należy do Skribly)'] : [],
    skipped: [],
    extraFiles: []
  }
  return {
    preview,
    commit() {
      const led = g.ledger.load()
      if (!groups) {
        if (ours) fs.rmSync(realTarget(file), { force: true })
        delete led.files[agent]
        g.ledger.save(led)
        return
      }
      led.files[agent] = {
        file,
        created: record ? record.created : source === undefined,
        groups: normalizePresets(agent, groups),
        entries: [],
        owned: true,
        at: record?.at || g.now().toISOString()
      }
      g.ledger.save(led)
      if (text !== source) writeText(file, text)
    }
  }
}

const work = (g: GuardEnv, agent: GuardAgent, groups: GuardPreset[] | undefined): Work =>
  agent === 'codex' ? codexWork(g, agent, groups) : jsonWork(g, agent, groups)

function plannedWork(g: GuardEnv, draft: AgentGuardDraft): Work[] {
  const wanted = normalizeGuardSettings({ agents: draft.agents, groups: draft.groups })
  const ledger = g.ledger.load()
  const out: Work[] = []
  for (const agent of GUARD_AGENTS) {
    if (wanted.agents.includes(agent)) out.push(work(g, agent, wanted.groups[agent]))
    else if (ledger.files[agent]) out.push(work(g, agent, undefined))
  }
  return out
}

export function guardPreview(g: GuardEnv, draft: AgentGuardDraft): AgentGuardPreview {
  const nodeAvailable = g.nodeAvailable()
  const notes: string[] = []
  if (draft.agents.includes('claude') && !nodeAvailable)
    notes.push(
      'Nie znaleziono polecenia node w PATH, więc dla Claude Code powstaną tylko reguły deklaratywne, bez haka.'
    )
  const wanted = normalizeGuardSettings({ agents: draft.agents, groups: draft.groups })
  for (const agent of wanted.agents) notes.push(...guardWarnings(agent, wanted.groups[agent], nodeAvailable))
  return { files: plannedWork(g, draft).map((w) => w.preview), nodeAvailable, notes }
}

export function guardApply(g: GuardEnv, draft: AgentGuardDraft): AgentGuardState {
  const jobs = plannedWork(g, draft)
  for (const job of jobs) job.commit()
  return guardState(g, normalizeGuardSettings({ ...draft, enabled: true }))
}

export function guardRemove(g: GuardEnv, agents?: GuardAgent[]): AgentGuardState {
  const ledger = g.ledger.load()
  for (const agent of agents || GUARD_AGENTS) if (ledger.files[agent]) work(g, agent, undefined).commit()
  return guardState(g)
}

export function guardState(g: GuardEnv, settings = DEFAULT_AGENT_GUARD): AgentGuardState {
  const ledger = g.ledger.load()
  const nodeAvailable = g.nodeAvailable()
  const agents: AgentGuardAgentState[] = GUARD_AGENTS.map((id) => {
    const record = ledger.files[id]
    const file = record?.file || agentFile(id, g)
    return {
      id,
      name: GUARD_AGENT_NAMES[id],
      file,
      fileExists: fs.existsSync(file),
      agentFound: fs.existsSync(agentDir(id, g)),
      experimental: id === 'codex',
      installed: !!record,
      groups: record?.groups || [],
      entries: record
        ? record.owned
          ? dangerPrefixes().length + effectivePresets(id, record.groups).length
          : record.entries.length
        : 0,
      hook: id !== 'claude' ? 'unsupported' : record?.hookDir ? 'installed' : nodeAvailable ? 'none' : 'node-missing',
      presets: GUARD_PRESETS_BY_AGENT[id]
    }
  })
  return {
    enabled: settings.enabled && agents.some((a) => a.installed),
    nodeAvailable,
    agents,
    unsupported: GUARD_UNSUPPORTED
  }
}
