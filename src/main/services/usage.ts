/*
 * Token use of the coding agents, read from their own session files and cut into the user's local days.
 *
 * What is counted
 * - Claude Code: every .jsonl under <CLAUDE_CONFIG_DIR or ~/.claude>/projects, at any depth, so sub agent and
 *   workflow files count too. A message is counted once however many lines and files repeat it (a resumed
 *   session copies earlier history); the line with the highest output count wins.
 * - Codex: every .jsonl under <CODEX_HOME or ~/.codex>/sessions and archived_sessions. Codex logs a running
 *   total, so the difference between two totals is attributed to the day of the later event. Its cached input
 *   is a part of its input count and is split out as cache read; it does not report cache writes.
 * - Copilot CLI: every events.jsonl under <COPILOT_HOME or ~/.copilot>/session-state. Each session.usage_record
 *   event is one request; its input count contains the cache read and cache write counts, which are split out
 *   (the session.shutdown totals of the same files confirm this). Reasoning tokens are a part of its output.
 * - Cursor Agent and the other agents the app knows leave no token counts in the files checked, so they have
 *   no source here and the board reports them as having no data.
 * - Every entry remembers the folder (cwd) its session ran in, so the board can cut use per project.
 * - Four kinds are kept apart (input, output, cache write, cache read) and each row has its model.
 * - Whole files are read, from the byte offset already parsed. A file is read again from the start only when
 *   it shrank, changed without growing, or its first bytes changed; a deleted file rebuilds the index.
 * - Pricing detail travels with the counts: Claude's cache writes to the 1 hour cache (cache_creation), Copilot's
 *   premium requests (the cost field of a usage record), and, for a model whose price table entry has a long-context
 *   threshold, the part of the counts from requests whose prompt (input, cache write and cache read) is over it.
 *   Prices themselves are applied by shared/cost.ts; the table can be passed in (the user's overrides).
 *
 * UsageIndex is the incremental reader (tests build their own with fixture folders); usageReport is the
 * process-wide instance behind the dashboard and usageBoardRows the one behind the usage board, which keeps
 * its own index for the period the person chose. Callers pass empty roots for an agent whose history files
 * may not be read (no consent); clearUsageCaches drops the indexes when those answers change.
 */
import { contextOf, type SessionDetail } from '@shared/task-tokens'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type {
  UsageAgent,
  UsageBoardRow,
  UsageCounts,
  UsageDay,
  UsageReport,
  UsageRow,
  UsageSource
} from '@shared/types'
import { longAbove } from '@shared/cost'
import { PRICES, type ModelPrice } from '@shared/prices'
import type { UsageExtra } from '@shared/types'
import {
  addCounts,
  addUsage,
  emptyCounts,
  lastDays,
  localDay,
  projectOf,
  zoneName,
  type UsageProject
} from '@shared/usage'
import { eachSequential } from '../sequential'

const DAYS = 14
const DAY_MS = 86_400_000
const CHUNK = 4 * 1024 * 1024
const HEAD = 64
const MAX_DEPTH = 12
const FRESH_MS = 15_000
const BOARD_IDLE_MS = 5 * 60_000

export interface UsageScanOptions {
  claudeRoots?: string[]
  codexRoots?: string[]
  copilotRoots?: string[]
  timeZone?: string
  now?: number
  days?: number
  prices?: readonly ModelPrice[]
}

interface Entry {
  agent: UsageAgent
  ts: number
  model: string
  session: string
  cwd: string
  counts: UsageCounts
  write1h?: number
  premium?: number
}

function priced(e: Entry, prices: readonly ModelPrice[]): UsageCounts & UsageExtra {
  const out: UsageCounts & UsageExtra = { ...e.counts }
  if (e.write1h) out.write1h = e.write1h
  if (e.premium) out.premium = e.premium
  const above = longAbove(e.model, prices)
  if (above !== undefined && e.counts.input + e.counts.cacheWrite + e.counts.cacheRead > above) {
    out.long = { ...e.counts }
    if (e.write1h) out.long1h = e.write1h
  }
  return out
}

interface FileState {
  agent: UsageAgent
  size: number
  mtimeMs: number
  offset: number
  head: string
  last?: { input: number; cached: number; output: number }
  model?: string
  cwd?: string
  session?: string
  entries: Entry[]
}

export const claudeRoots = (): string[] => [
  path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects')
]
export const codexRoots = (): string[] => {
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')
  return [path.join(home, 'sessions'), path.join(home, 'archived_sessions')]
}

export const copilotRoots = (): string[] => [
  path.join(process.env.COPILOT_HOME || path.join(os.homedir(), '.copilot'), 'session-state')
]

const wanted: Record<UsageAgent, (name: string) => boolean> = {
  claude: (name) => name.endsWith('.jsonl'),
  codex: (name) => name.endsWith('.jsonl'),
  copilot: (name) => name === 'events.jsonl'
}

const shown = (p: string): string => {
  const home = os.homedir()
  return p === home || p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p
}

type Counters = Record<string, unknown>

interface ClaudeRecord {
  message?: { id?: string; model?: unknown; usage?: Counters & { cache_creation?: Counters | null } } | null
  timestamp: string
  uuid?: string
  sessionId?: unknown
  cwd?: unknown
}

interface CopilotRecord {
  type?: string
  id?: unknown
  timestamp: string
  data?: { context?: { cwd?: unknown }; sessionId?: unknown; usage?: Counters }
}

interface CodexRecord {
  type?: string
  timestamp: string
  payload?: {
    type?: string
    cwd?: unknown
    model?: unknown
    info?: { total_token_usage?: Counters }
  }
}

async function listFiles(
  root: string,
  since: number,
  accept: (name: string) => boolean,
  out: Array<{ file: string; size: number; mtimeMs: number }> = [],
  depth = 0
): Promise<typeof out> {
  if (depth > MAX_DEPTH) return out
  let entries: fs.Dirent[]
  try {
    entries = await fs.promises.readdir(root, { withFileTypes: true })
  } catch {
    return out
  }
  await eachSequential(entries, async (entry) => {
    const full = path.join(root, entry.name)
    if (entry.isDirectory()) await listFiles(full, since, accept, out, depth + 1)
    else if (entry.isFile() && accept(entry.name)) {
      try {
        const st = await fs.promises.stat(full)
        if (st.mtimeMs >= since) out.push({ file: full, size: st.size, mtimeMs: st.mtimeMs })
      } catch {}
    }
  })
  return out
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
const isJson = (text: string): boolean => {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

async function readLines(
  file: string,
  start: number,
  size: number,
  onLine: (line: string, at: number) => void
): Promise<number> {
  const handle = await fs.promises.open(file, 'r')
  try {
    let pos = start
    let lineStart = start
    let carry = Buffer.alloc(0)
    const readChunk = async (): Promise<void> => {
      if (pos >= size) return
      const buf = Buffer.alloc(Math.min(CHUNK, size - pos))
      const { bytesRead } = await handle.read(buf, 0, buf.length, pos)
      if (!bytesRead) return
      pos += bytesRead
      let chunk = carry.length ? Buffer.concat([carry, buf.subarray(0, bytesRead)]) : buf.subarray(0, bytesRead)
      let from = 0
      for (let nl = chunk.indexOf(10, from); nl !== -1; nl = chunk.indexOf(10, from)) {
        const line = chunk.toString('utf8', from, nl)
        if (line.trim()) onLine(line, lineStart)
        lineStart += nl - from + 1
        from = nl + 1
      }
      chunk = chunk.subarray(from)
      carry = Buffer.from(chunk)
      await readChunk()
    }
    await readChunk()
    if (carry.length) {
      const text = carry.toString('utf8')
      if (!text.trim()) return pos
      if (isJson(text)) {
        onLine(text, lineStart)
        return pos
      }
      return lineStart
    }
    return pos
  } finally {
    await handle.close()
  }
}

async function headOf(file: string): Promise<string> {
  const handle = await fs.promises.open(file, 'r')
  try {
    const buf = Buffer.alloc(HEAD)
    const { bytesRead } = await handle.read(buf, 0, HEAD, 0)
    return buf.toString('latin1', 0, bytesRead)
  } finally {
    await handle.close()
  }
}

export class UsageIndex {
  private files = new Map<string, FileState>()
  private messages = new Map<string, Entry & { output: number }>()
  private coveredSince: number | undefined

  release(): void {
    this.reset()
    this.coveredSince = undefined
  }

  private reset(): void {
    this.files.clear()
    this.messages.clear()
  }

  private claudeLine(file: string, at: number, line: string, keep: number): void {
    if (!line.includes('"usage"')) return
    let obj: ClaudeRecord | null
    try {
      obj = JSON.parse(line) as ClaudeRecord | null
    } catch {
      return
    }
    if (!obj) return
    const message = obj?.message
    const usage = message?.usage
    const model = typeof message?.model === 'string' ? message.model : ''
    const ts = Date.parse(obj?.timestamp)
    if (!usage || typeof usage !== 'object' || !model || model === '<synthetic>' || Number.isNaN(ts) || ts < keep)
      return
    const counts: UsageCounts = {
      input: num(usage.input_tokens),
      output: num(usage.output_tokens),
      cacheWrite: num(usage.cache_creation_input_tokens),
      cacheRead: num(usage.cache_read_input_tokens)
    }
    if (!counts.input && !counts.output && !counts.cacheWrite && !counts.cacheRead) return
    const key = message.id ? `m:${message.id}` : obj.uuid ? `u:${obj.uuid}` : `f:${file}:${at}`
    const had = this.messages.get(key)
    if (had && had.output >= counts.output) return
    const session = typeof obj.sessionId === 'string' && obj.sessionId ? obj.sessionId : path.basename(file, '.jsonl')
    const cwd = typeof obj.cwd === 'string' ? obj.cwd : ''
    const creation = usage.cache_creation
    const write1h = Math.min(
      counts.cacheWrite,
      creation && typeof creation === 'object' ? num(creation.ephemeral_1h_input_tokens) : 0
    )
    this.messages.set(key, {
      agent: 'claude',
      ts,
      model,
      session,
      cwd,
      counts,
      output: counts.output,
      ...(write1h ? { write1h } : {})
    })
  }

  private copilotLine(file: string, at: number, state: FileState, line: string, keep: number): void {
    const isRecord = line.includes('session.usage_record')
    if (!isRecord && !line.includes('session.start')) return
    let obj: CopilotRecord | null
    try {
      obj = JSON.parse(line) as CopilotRecord | null
    } catch {
      return
    }
    if (obj?.type === 'session.start') {
      if (typeof obj.data?.context?.cwd === 'string') state.cwd = obj.data.context.cwd
      if (typeof obj.data?.sessionId === 'string') state.session = obj.data.sessionId
      return
    }
    if (obj?.type !== 'session.usage_record') return
    const usage = obj.data?.usage
    const ts = Date.parse(obj.timestamp)
    if (!usage || typeof usage !== 'object' || Number.isNaN(ts) || ts < keep) return
    const cacheRead = num(usage.cacheReadTokens)
    const cacheWrite = num(usage.cacheWriteTokens)
    const counts: UsageCounts = {
      input: Math.max(0, num(usage.inputTokens) - cacheRead - cacheWrite),
      output: num(usage.outputTokens),
      cacheWrite,
      cacheRead
    }
    if (!counts.input && !counts.output && !counts.cacheWrite && !counts.cacheRead) return
    const key = typeof obj.id === 'string' && obj.id ? `c:${obj.id}` : `f:${file}:${at}`
    if (this.messages.has(key)) return
    const model = typeof usage.model === 'string' && usage.model ? usage.model : 'unknown'
    const session = state.session || path.basename(path.dirname(file))
    const premium = num(usage.cost)
    this.messages.set(key, {
      agent: 'copilot',
      ts,
      model,
      session,
      cwd: state.cwd || '',
      counts,
      output: counts.output,
      ...(premium ? { premium } : {})
    })
  }

  private codexLine(file: string, state: FileState, line: string, keep: number): void {
    if (!line.includes('token_count') && !line.includes('turn_context') && !line.includes('session_meta')) return
    let obj: CodexRecord | null
    try {
      obj = JSON.parse(line) as CodexRecord | null
    } catch {
      return
    }
    const payload = obj?.payload
    if (obj?.type === 'session_meta' || obj?.type === 'turn_context') {
      if (typeof payload?.cwd === 'string' && payload.cwd) state.cwd = payload.cwd
      if (obj.type === 'turn_context' && typeof payload?.model === 'string' && payload.model)
        state.model = payload.model
      return
    }
    if (payload?.type !== 'token_count') return
    const total = payload.info?.total_token_usage
    if (!total || typeof total !== 'object') return
    const now = {
      input: num(total.input_tokens),
      cached: num(total.cached_input_tokens),
      output: num(total.output_tokens)
    }
    const before = state.last || { input: 0, cached: 0, output: 0 }
    const restarted = now.input < before.input || now.output < before.output || now.cached < before.cached
    const base = restarted ? { input: 0, cached: 0, output: 0 } : before
    state.last = now
    const cached = now.cached - base.cached
    const counts: UsageCounts = {
      input: Math.max(0, now.input - base.input - cached),
      output: now.output - base.output,
      cacheWrite: 0,
      cacheRead: cached
    }
    const ts = Date.parse(obj?.timestamp ?? '')
    if (Number.isNaN(ts) || ts < keep || (!counts.input && !counts.output && !counts.cacheRead)) return
    state.entries.push({
      agent: 'codex',
      ts,
      model: state.model || 'unknown',
      session: path.basename(file, '.jsonl'),
      cwd: state.cwd || '',
      counts
    })
  }

  async scan(options: UsageScanOptions = {}): Promise<UsageReport> {
    const read = await this.read(options)
    return this.report(read.keys, read.timeZone, read.sources, options.prices ?? PRICES)
  }

  async board(options: UsageScanOptions & { projects?: UsageProject[] } = {}): Promise<UsageBoardData> {
    const read = await this.read(options)
    return this.boardRows(read.keys, read.timeZone, read.sources, options.projects || [], options.prices ?? PRICES)
  }

  async sessionTotals(options: UsageScanOptions = {}): Promise<Map<string, UsageCounts>> {
    await this.read(options)
    const out = new Map<string, UsageCounts>()
    for (const e of this.entries()) {
      const key = `${e.agent}\u0000${e.session}`
      let sum = out.get(key)
      if (!sum) out.set(key, (sum = emptyCounts()))
      addCounts(sum, e.counts)
    }
    return out
  }

  async sessionDetails(options: UsageScanOptions = {}): Promise<Map<string, SessionDetail>> {
    await this.read(options)
    const out = new Map<string, SessionDetail>()
    for (const e of this.entries()) {
      const key = `${e.agent}\u0000${e.session}`
      let detail = out.get(key)
      if (!detail) out.set(key, (detail = { models: {}, lastTs: 0, context: 0, messages: 0 }))
      addUsage((detail.models[e.model] ??= emptyCounts()), priced(e, options.prices ?? PRICES))
      detail.messages++
      if (e.ts >= detail.lastTs) {
        detail.lastTs = e.ts
        detail.context = contextOf(e.counts)
      }
    }
    return out
  }

  async sessionRows(
    options: UsageScanOptions = {},
    [from, to]: readonly [number, number] = [0, Infinity]
  ): Promise<Map<string, UsageRow[]>> {
    await this.read(options)
    const out = new Map<string, UsageRow[]>()
    for (const e of this.entries()) {
      if (e.ts < from || e.ts >= to) continue
      const key = `${e.agent}\u0000${e.session}`
      const rows = out.get(key) ?? []
      if (!rows.length) out.set(key, rows)
      let row = rows.find((r) => r.model === e.model)
      if (!row) rows.push((row = { agent: e.agent, model: e.model, ...emptyCounts() }))
      addUsage(row, priced(e, options.prices ?? PRICES))
    }
    return out
  }

  private async read(options: UsageScanOptions): Promise<{ keys: string[]; timeZone: string; sources: UsageSource[] }> {
    const now = options.now ?? Date.now()
    const timeZone = zoneName(options.timeZone)
    const dayCount = options.days ?? DAYS
    const keys = lastDays(dayCount, localDay(now, timeZone))
    const since = now - (dayCount + 2) * DAY_MS
    const roots: Array<{ agent: UsageAgent; roots: string[] }> = [
      { agent: 'claude', roots: options.claudeRoots ?? claudeRoots() },
      { agent: 'codex', roots: options.codexRoots ?? codexRoots() },
      { agent: 'copilot', roots: options.copilotRoots ?? copilotRoots() }
    ]
    const found: Array<{ agent: UsageAgent; file: string; size: number; mtimeMs: number }> = []
    const sources: UsageSource[] = []
    await eachSequential(roots, async ({ agent, roots: list }) => {
      const present = list.filter((r) => fs.existsSync(r))
      let files = 0
      await eachSequential(present, async (root) => {
        for (const f of await listFiles(root, since, wanted[agent])) {
          found.push({ agent, ...f })
          files++
        }
      })
      if (present.length) sources.push({ agent, folders: present.map(shown), files })
    })

    if (this.coveredSince !== undefined && since < this.coveredSince) this.reset()
    const current = new Map(found.map((f) => [f.file, f]))
    const heads = new Map<string, string>()
    let rebuild = false
    await eachSequential([...this.files], async ([file, state]) => {
      const f = current.get(file)
      if (!f) {
        if (!fs.existsSync(file)) rebuild = true
        return
      }
      if (f.size < state.offset || (f.size === state.size && f.mtimeMs !== state.mtimeMs)) rebuild = true
      else if (f.size !== state.size) {
        const head = await headOf(file).catch(() => '')
        heads.set(file, head)
        const n = Math.min(head.length, state.head.length)
        if (head.slice(0, n) !== state.head.slice(0, n)) rebuild = true
      }
    })
    if (rebuild) this.reset()

    await eachSequential(found, async (f) => {
      const known = this.files.get(f.file)
      if (known && known.size === f.size && known.mtimeMs === f.mtimeMs) return
      try {
        const head = heads.get(f.file) ?? (await headOf(f.file))
        const state: FileState = known ?? { agent: f.agent, size: 0, mtimeMs: 0, offset: 0, head, entries: [] }
        this.files.set(f.file, state)
        const onLine = (line: string, at: number): void => {
          if (state.agent === 'claude') this.claudeLine(f.file, at, line, since)
          else if (state.agent === 'codex') this.codexLine(f.file, state, line, since)
          else this.copilotLine(f.file, at, state, line, since)
        }
        state.offset = await readLines(f.file, state.offset, f.size, onLine)
        state.size = f.size
        state.mtimeMs = f.mtimeMs
        state.head = head
      } catch {
        this.files.delete(f.file)
      }
    })
    this.prune(since)
    return { keys, timeZone, sources }
  }

  private prune(since: number): void {
    for (const [key, e] of this.messages) if (e.ts < since) this.messages.delete(key)
    for (const state of this.files.values())
      if (state.entries.some((e) => e.ts < since)) state.entries = state.entries.filter((e) => e.ts >= since)
    this.coveredSince = since
  }

  private entries(): Iterable<Entry> {
    const all: Entry[] = [...this.messages.values()]
    for (const state of this.files.values()) all.push(...state.entries)
    return all
  }

  private boardRows(
    keys: string[],
    timeZone: string,
    sources: UsageSource[],
    projects: UsageProject[],
    prices: readonly ModelPrice[]
  ): UsageBoardData {
    const inside = new Set(keys)
    const rows = new Map<string, UsageBoardRow>()
    const records: Record<string, number> = {}
    for (const e of this.entries()) {
      const date = localDay(e.ts, timeZone)
      if (!inside.has(date)) continue
      const project = projectOf(e.cwd, projects)
      const id = `${date}\u0000${e.agent}\u0000${e.model}\u0000${project.path}`
      let row = rows.get(id)
      if (!row)
        rows.set(
          id,
          (row = {
            date,
            agent: e.agent,
            model: e.model,
            project: project.path,
            projectName: project.name,
            ...emptyCounts()
          })
        )
      addUsage(row, priced(e, prices))
      records[e.agent] = (records[e.agent] || 0) + 1
    }
    const sorted = [...rows.values()].toSorted(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.agent.localeCompare(b.agent) ||
        a.project.localeCompare(b.project) ||
        a.model.localeCompare(b.model)
    )
    return { rows: sorted, records, sources, timeZone, days: keys }
  }

  private report(keys: string[], timeZone: string, sources: UsageSource[], prices: readonly ModelPrice[]): UsageReport {
    const byDay = new Map<string, { rows: Map<string, UsageRow>; sessions: Set<string> }>()
    for (const key of keys) byDay.set(key, { rows: new Map(), sessions: new Set() })
    const add = (agent: UsageAgent, e: Entry): void => {
      const bucket = byDay.get(localDay(e.ts, timeZone))
      if (!bucket) return
      const id = `${agent}\u0000${e.model}`
      let row = bucket.rows.get(id)
      if (!row) bucket.rows.set(id, (row = { agent, model: e.model, ...emptyCounts() }))
      addUsage(row, priced(e, prices))
      bucket.sessions.add(`${agent}:${e.session}`)
    }
    for (const e of this.entries()) add(e.agent, e)
    const days: UsageDay[] = keys.map((date) => {
      const bucket = byDay.get(date) ?? { rows: new Map<string, UsageRow>(), sessions: new Set<string>() }
      const rows = [...bucket.rows.values()].toSorted(
        (a, b) => a.agent.localeCompare(b.agent) || a.model.localeCompare(b.model)
      )
      return { date, sessions: bucket.sessions.size, rows }
    })
    return { days, sources, timeZone }
  }
}

export interface UsageBoardData {
  rows: UsageBoardRow[]
  records: Record<string, number>
  sources: UsageSource[]
  timeZone: string
  days: string[]
}

const shared = new UsageIndex()
const boardIndex = new UsageIndex()
let boardQueue: Promise<unknown> = Promise.resolve()

let boardIdle: NodeJS.Timeout | undefined

export function usageBoardRows(
  days: number,
  projects: UsageProject[],
  prices?: readonly ModelPrice[],
  scan?: UsageScanOptions
): Promise<UsageBoardData> {
  const run = boardQueue.then(() => boardIndex.board({ days, projects, prices, ...scan }))
  boardQueue = run.catch(() => undefined)
  clearTimeout(boardIdle)
  boardIdle = setTimeout(() => boardIndex.release(), BOARD_IDLE_MS)
  boardIdle.unref()
  return run
}
const historyIndex = new UsageIndex()
let historyQueue: Promise<unknown> = Promise.resolve()
let historyIdle: NodeJS.Timeout | undefined

export function usageSessionTotals(scan?: UsageScanOptions): Promise<Map<string, UsageCounts>> {
  const run = historyQueue.then(() => historyIndex.sessionTotals(scan))
  historyQueue = run.catch(() => undefined)
  clearTimeout(historyIdle)
  historyIdle = setTimeout(() => historyIndex.release(), BOARD_IDLE_MS)
  historyIdle.unref()
  return run
}

export function usageSessionDetails(scan?: UsageScanOptions): Promise<Map<string, SessionDetail>> {
  const run = historyQueue.then(() => historyIndex.sessionDetails(scan))
  historyQueue = run.catch(() => undefined)
  clearTimeout(historyIdle)
  historyIdle = setTimeout(() => historyIndex.release(), BOARD_IDLE_MS)
  historyIdle.unref()
  return run
}

export function usageSessionRows(
  scan?: UsageScanOptions,
  range?: readonly [number, number]
): Promise<Map<string, UsageRow[]>> {
  const run = historyQueue.then(() => historyIndex.sessionRows(scan, range))
  historyQueue = run.catch(() => undefined)
  clearTimeout(historyIdle)
  historyIdle = setTimeout(() => historyIndex.release(), BOARD_IDLE_MS)
  historyIdle.unref()
  return run
}

let cache: { at: number; report: UsageReport; prices: readonly ModelPrice[]; key: string } | undefined
let inflight: { key: string; promise: Promise<UsageReport> } | undefined

const scanKey = (prices: readonly ModelPrice[], scan?: UsageScanOptions): string =>
  `${scan?.claudeRoots?.join(',') ?? 'd'}|${scan?.codexRoots?.join(',') ?? 'd'}|${scan?.copilotRoots?.join(',') ?? 'd'}`

export function clearUsageCaches(): void {
  cache = undefined
  inflight = undefined
  shared.release()
  boardIndex.release()
  historyIndex.release()
}

export function usageReport(prices: readonly ModelPrice[] = PRICES, scan?: UsageScanOptions): Promise<UsageReport> {
  const key = scanKey(prices, scan)
  if (cache && cache.prices === prices && cache.key === key && Date.now() - cache.at < FRESH_MS)
    return Promise.resolve(cache.report)
  if (inflight?.key === key) return inflight.promise
  if (cache && cache.key !== key) shared.release()
  const promise = shared
    .scan({ ...scan, prices })
    .then((report) => {
      cache = { at: Date.now(), report, prices, key }
      return report
    })
    .finally(() => {
      if (inflight?.promise === promise) inflight = undefined
    })
  inflight = { key, promise }
  return promise
}
