/*
 * The IO of the subscription limits in the title bar (shared/plan-limits.ts holds the shapes and parsers).
 *
 * - Claude Code: the limits recorder is a status-line command. Installing it, only after the person confirms in
 *   Settings → Cost, copies resources/hooks/claude-limits-statusline.mjs to limits/ in the data folder and sets
 *   statusLine in Claude Code's settings.json to run it. A status line the person already had is kept in the ledger
 *   (limits/recorder.json) and in chain.json, which the recorder runs on every call, so its output stays on screen.
 *   The first change to settings.json is preceded by a copy in backups/plan-limits of the data folder, readable by its
 *   owner only. Removing puts the person's own statusLine back (or deletes the key when there was none), but only while
 *   the value is still Skribly's; a status line changed by hand since is left alone. The file is edited in place with
 *   jsonc-parser, so comments, formatting and other keys stay.
 * - Codex: the newest session file under the roots the history consent allows is read from its end, for the last
 *   rate_limits of a token_count event. Nothing is written for Codex.
 * Every path comes from the environment argument, so tests run on temporary folders.
 */
import fs from 'node:fs'
import { writeFresh } from './task-files'
import path from 'node:path'
import { applyEdits, modify } from 'jsonc-parser'
import {
  parseClaudeRecord,
  parseCodexLimits,
  type AgentLimits,
  type LimitsRecorderState,
  type PlanLimitsReport
} from '@shared/plan-limits'
import { agentFile, formatting, parseConfig, writeText, type GuardEnv } from './agent-guard'

export type LimitsEnv = Pick<GuardEnv, 'home' | 'env' | 'dataDir' | 'hooksSource' | 'now' | 'nodeAvailable'>

interface RecorderLedger {
  command: string
  previous?: unknown
  backup?: string
  at: string
}

const SCRIPT = 'claude-limits-statusline.mjs'
const TAIL_BYTES = 512 * 1024

export const limitsDir = (g: Pick<LimitsEnv, 'dataDir'>): string => path.join(g.dataDir, 'limits')
export const recorderCommand = (g: Pick<LimitsEnv, 'dataDir'>): string => `node "${path.join(limitsDir(g), SCRIPT)}"`
const ledgerFile = (g: Pick<LimitsEnv, 'dataDir'>): string => path.join(limitsDir(g), 'recorder.json')

const readText = (file: string): string | undefined => {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

function loadLedger(g: LimitsEnv): RecorderLedger | undefined {
  try {
    const value = JSON.parse(readText(ledgerFile(g)) ?? '') as Partial<RecorderLedger>
    return typeof value.command === 'string' ? (value as RecorderLedger) : undefined
  } catch {
    return undefined
  }
}

const commandOf = (value: unknown): string | undefined => {
  if (!value || typeof value !== 'object') return undefined
  const c = (value as Record<string, unknown>).command
  return typeof c === 'string' ? c : undefined
}

function statusLineNow(file: string): unknown {
  const text = readText(file)
  return text === undefined ? undefined : parseConfig(text, file).statusLine
}

export function recorderState(g: LimitsEnv): LimitsRecorderState {
  const file = agentFile('claude', g)
  const nodeAvailable = g.nodeAvailable()
  const ledger = loadLedger(g)
  let current: unknown
  try {
    current = statusLineNow(file)
  } catch {
    current = undefined
  }
  if (!ledger) return { status: nodeAvailable ? 'none' : 'node-missing', settingsFile: file, nodeAvailable }
  const chained = commandOf(ledger.previous)
  const status = commandOf(current) === ledger.command ? 'installed' : 'replaced'
  return { status, settingsFile: file, nodeAvailable, ...(chained ? { chained } : {}) }
}

function setStatusLine(file: string, value: unknown): void {
  const source = readText(file) ?? ''
  const text = source.trim() ? source : '{}\n'
  const next = applyEdits(text, modify(text, ['statusLine'], value, { formattingOptions: formatting(text) }))
  writeText(file, next.endsWith('\n') ? next : `${next}\n`)
}

function backup(g: LimitsEnv, file: string): string | undefined {
  if (!fs.existsSync(file)) return undefined
  const dir = path.join(g.dataDir, 'backups', 'plan-limits')
  fs.mkdirSync(dir, { recursive: true })
  const target = path.join(dir, `claude-${g.now().toISOString().replace(/[:.]/g, '-')}.json`)
  fs.copyFileSync(fs.realpathSync(file), target)
  fs.chmodSync(target, 0o600)
  return target
}

export function installRecorder(g: LimitsEnv): LimitsRecorderState {
  if (!g.nodeAvailable())
    throw new Error('Brak polecenia node w PATH, a linia statusu Claude Code bez niego nie zadziała.')
  const file = agentFile('claude', g)
  const source = readText(file)
  const config = source === undefined ? {} : parseConfig(source, file)
  const command = recorderCommand(g)
  const old = loadLedger(g)
  if (old && commandOf(config.statusLine) === command) return recorderState(g)
  const previous = commandOf(config.statusLine) === command ? old?.previous : config.statusLine
  const dir = limitsDir(g)
  fs.mkdirSync(dir, { recursive: true })
  fs.copyFileSync(path.join(g.hooksSource, SCRIPT), path.join(dir, SCRIPT))
  const chained = commandOf(previous)
  const chainFile = path.join(dir, 'chain.json')
  writeFresh(chainFile, `${JSON.stringify(chained ? { command: chained } : {})}\n`)
  fs.chmodSync(chainFile, 0o600)
  const saved = old?.backup || backup(g, file)
  const padding = previous && typeof previous === 'object' ? (previous as Record<string, unknown>).padding : undefined
  setStatusLine(file, { type: 'command', command, ...(typeof padding === 'number' ? { padding } : {}) })
  const ledger: RecorderLedger = { command, at: g.now().toISOString(), ...(saved ? { backup: saved } : {}) }
  if (previous !== undefined) ledger.previous = previous
  writeFresh(ledgerFile(g), `${JSON.stringify(ledger, null, 2)}\n`)
  fs.chmodSync(ledgerFile(g), 0o600)
  return recorderState(g)
}

export function removeRecorder(g: LimitsEnv): LimitsRecorderState {
  const ledger = loadLedger(g)
  if (!ledger) return recorderState(g)
  const file = agentFile('claude', g)
  if (fs.existsSync(file) && commandOf(statusLineNow(file)) === ledger.command) setStatusLine(file, ledger.previous)
  const dir = limitsDir(g)
  for (const name of [SCRIPT, 'chain.json', 'claude.json', 'recorder.json'])
    fs.rmSync(path.join(dir, name), { force: true })
  try {
    fs.rmdirSync(dir)
  } catch {}
  return recorderState(g)
}

function newestJsonl(dir: string): { file: string; mtime: number } | undefined {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return undefined
  }
  let best: { file: string; mtime: number } | undefined
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.jsonl')) continue
    const file = path.join(dir, e.name)
    const mtime = fs.statSync(file).mtimeMs
    if (!best || mtime > best.mtime) best = { file, mtime }
  }
  if (best) return best
  const dirs = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .toSorted((a, b) => b.localeCompare(a))
  for (const name of dirs) {
    const found = newestJsonl(path.join(dir, name))
    if (found) return found
  }
  return undefined
}

function tailLines(file: string): string[] {
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const start = Math.max(0, size - TAIL_BYTES)
    const buf = Buffer.alloc(size - start)
    fs.readSync(fd, buf, 0, buf.length, start)
    const lines = buf.toString('utf8').split('\n')
    return start > 0 ? lines.slice(1) : lines
  } finally {
    fs.closeSync(fd)
  }
}

export function readCodexLimits(roots: readonly string[], now: number): AgentLimits | undefined {
  const newest = roots
    .map((root) => newestJsonl(root))
    .filter((f): f is { file: string; mtime: number } => !!f)
    .toSorted((a, b) => b.mtime - a.mtime)[0]
  if (!newest) return undefined
  const lines = tailLines(newest.file)
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"rate_limits"')) continue
    try {
      const event = JSON.parse(lines[i]) as { timestamp?: unknown; payload?: { rate_limits?: unknown } }
      const at = typeof event.timestamp === 'string' ? Date.parse(event.timestamp) : Number.NaN
      return parseCodexLimits(event.payload?.rate_limits, Number.isFinite(at) ? at : newest.mtime, now)
    } catch {}
  }
  return undefined
}

export function readPlanLimits(g: LimitsEnv, codexRoots: readonly string[]): PlanLimitsReport {
  const now = g.now().getTime()
  const agents: AgentLimits[] = []
  const text = readText(path.join(limitsDir(g), 'claude.json'))
  if (text !== undefined) {
    try {
      const claude = parseClaudeRecord(JSON.parse(text), now)
      if (claude) agents.push(claude)
    } catch {}
  }
  const codex = readCodexLimits(codexRoots, now)
  if (codex) agents.push(codex)
  return { agents }
}
