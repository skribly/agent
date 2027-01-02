/*
 * Manages pseudo terminals used for shells and coding agent sessions.
 * It creates terminal processes, streams input and output, and tracks terminal lifecycle for renderer clients.
 * Terminals live in the main process, so switching a view or reloading the window does not stop them; the interface
 * gets the stream and the last output, with the sizes it was printed at, when it reconnects. detect.ts finds the pane state (working, waiting for a
 * decision, done, ready) from a hidden copy of the screen. A foreground agent started through node or Python is found by
 * its command line and then by the banner on screen (for 30 s); another program such as vim, ssh or npm run keeps the
 * pane's agent and drops it from a shell. A new Claude Code pane gets the id of its conversation at the start
 * (sessionArgs), and the id counts as its session once the file of that conversation is there, because one in which
 * nothing was said cannot be resumed. Only where no id was given (Codex, an agent started by hand) or the conversation
 * was left with /clear is the session looked for among the new files of the folder, after a turn (at most every 10 s),
 * and only when the person pressed Enter after the last line of the known conversation. The agent start command is typed into the shell, by name from PATH
 * to keep shell aliases, or by full path. Remote panes use ssh, enter the folder and start a login shell. Echo of what
 * the user just typed is not work. Showing a pane to the person turns done into ready. Panes are saved on change and
 * restored after a start with the same ids: agents with a native session resume, the rest come back as a shell with a
 * hint; at quit the list is saved before the processes end, without overwriting it. Until the restore of a start is
 * done (holdSavedSessions), a save keeps the panes that are not back yet, so quitting right after a start loses none.
 * One failing or already closed pane never stops the others. The Resources view reads the process id of each pane
 * whose program still runs. A new agent session without a chosen model starts with the agent's default model from
 * Settings (defaultModels); a resumed one keeps its own. A usage limit on the bottom of the screen of a Claude Code or
 * Codex pane is published with the pane (limit, cleared when the agent works again), with the wish to continue after
 * the reset (armLimitResume). A state sent by the agent's own hook (agent-hooks.ts) wins over the screen until the
 * person types into the pane or 30 minutes pass, except that an approval prompt on screen always shows. readyForText
 * says whether a text typed by the app itself would reach the agent's prompt: between two turns, with no question and
 * no usage limit on screen, and with no shell in front. Messages from the tracker (tracker-replies.ts) are published
 * with the pane and never saved. A brief pane runs one command for the chat and ends: it is never kept in tmux and
 * never saved, so it does not come back after a restart. A script is given to the shell as an argument instead of being
 * typed at its prompt. restartTerminal ends a pane and starts it again under the same id, with its pin, label and own
 * window; what the ended process still sends is dropped, so it never reaches the new one.
 */
import { withLegacyEnv } from '../legacy'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { IPty } from '@lydell/node-pty'
import { workingFolderMissing } from '@shared/missing-folder'
import { TerminalTape, type TapePart } from '@shared/terminal-tape'
import { parseUsageLimit, resetTime, sameLimit } from '@shared/usage-limit'
import {
  approvalBody,
  guardAnswer,
  parseApproval,
  type Approval,
  type ApprovalKind,
  type ApprovalResult
} from '@shared/approval'
import { meaningLine } from '@shared/attention'
import type { PaneMessage } from '@shared/pane-message'
import type {
  AgentId,
  DetectionExplain,
  SessionKind,
  TerminalCreate,
  TerminalInfo,
  TerminalPreview,
  TerminalStatus
} from '@shared/types'
import { emit } from '../bus'
import { refuseWhenQuitting } from '../children'
import {
  DEFAULT_AUTOMATION,
  automationEnv,
  isDefaultAutomation,
  normalizeAutomation,
  withAutomation,
  type ProjectAutomation
} from '@shared/automation'
import { parseKept, tmuxAttach, tmuxKill, tmuxList, tmuxServerSetup } from '@shared/keep-sessions'
import { wslSpawn } from '@shared/wsl'
import { wslAllowed } from '@shared/settings-experimental'
import { NO_SESSION_MCP } from '@shared/session-mcp'
import { run, which } from '../env'
import { readJson, writeJson } from '../store'
import { setApprovalSource } from './approvals'
import { noticeSession } from './notices'
import { forgetAttention, freezeAttention, recordAttention, seenAttention, unseenAttention } from './attention'
import { sessionMcpFor } from './session-mcp'
import { forgetPark, freezeParks, listParks, setPark } from './session-park'
import { closeSessionWindow } from '../session-windows'
import { agentSpec, customAgent, isCustomKind, resolveAgent } from './agents'
import { validEffort } from '@shared/task-stages'
import { modelFor } from '@shared/preferences'
import { paneBinDir } from './cli-shim'
import { noteTaskSession } from './task-ledger'
import {
  ACTIVE_MS,
  ActivityWindow,
  agentFromArgs,
  agentFromBinary,
  agentFromScreen,
  classify,
  hookVerdict,
  INTERPRETERS,
  previewLines,
  QUIET_MS,
  ScreenTracker,
  SHELLS,
  step,
  withHook,
  type HookMark,
  type Verdict
} from './detect'
import { DISCOVERABLE, findSession, sessionFile } from './native-sessions'
import { getProject } from './projects'
import { getSettings } from './settings'
import { trackerEnv } from './trackers/env'
import type * as NodePty from '@lydell/node-pty'
import { eachSequential } from '../sequential'

interface Session {
  info: TerminalInfo
  kept?: boolean
  brief?: boolean
  pty: IPty
  tape: TerminalTape
  received: number
  screen: ScreenTracker
  activity: ActivityWindow
  lastOutput: number
  lastAny: number
  firstOutput?: number
  lastInput: number
  dirty: boolean
  busySince?: number
  turn: boolean
  booted: boolean
  exited: boolean
  verdict?: Verdict
  hook?: HookMark
  source: DetectionExplain['source']
  process?: string
  processCheckedAt: number
  identifyUntil: number
  agentSince: number
  lastDiscovery: number
  conversation?: string
  lastEnter: number
  timers: NodeJS.Timeout[]
}

const sessions = new Map<string, Session>()
const TICK_MS = 250
const NAME_RE = /^[a-z][a-z0-9_-]{0,31}$/

export const terminalEvents = new EventEmitter()
terminalEvents.setMaxListeners(200)

let ptyModule: typeof NodePty | undefined
async function loadPty() {
  ptyModule ??= await import('@lydell/node-pty')
  return ptyModule
}

const isWin = process.platform === 'win32'

export function windowsShell(pwsh: string | undefined, runsTool: boolean): { file: string; args: string[] } {
  if (pwsh) return { file: pwsh, args: ['-NoLogo'] }
  return { file: 'powershell.exe', args: ['-NoLogo', ...(runsTool ? ['-ExecutionPolicy', 'RemoteSigned'] : [])] }
}

function shell(runsTool = false): { file: string; args: string[] } {
  if (isWin) return windowsShell(which('pwsh'), runsTool)
  return { file: process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash'), args: ['-l'] }
}

export function quote(arg: string): string {
  if (/^[\w@%+=:,./-]+$/.test(arg)) return arg
  if (isWin) return `'${arg.replace(/'/g, "''")}'`
  return `'${arg.replace(/'/g, `'\\''`)}'`
}

const posixQuote = (arg: string): string => (/^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`)

const builtinAgent = (kind: SessionKind): AgentId | undefined =>
  kind === 'shell' || isCustomKind(kind) ? undefined : kind
const hasAgent = (s: Session): boolean => Boolean(s.info.agent) || isCustomKind(s.info.kind)

function notify(s: Session, status: 'blocked' | 'done', worked: number): void {
  if (s.info.hidden || !hasAgent(s)) return
  if (status === 'done' && worked < 15_000) return
  noticeSession(
    { id: s.info.id, title: s.info.title, status },
    { agent: s.info.agent ?? s.info.kind, projectId: s.info.projectId }
  )
}

function publish(s: Session): void {
  emit('term:status', { ...s.info })
  terminalEvents.emit('status', { ...s.info })
}

function trackAttention(s: Session, status: TerminalStatus): void {
  if (s.info.hidden || !hasAgent(s) || !sessions.has(s.info.id)) return
  const lines = status === 'working' || status === 'starting' || status === 'idle' ? [] : s.screen.screen().lines
  const reason = status === 'blocked' ? 'blocked' : undefined
  recordAttention(s.info.id, {
    status,
    exitCode: s.info.exitCode,
    now: Date.now(),
    line: status === 'blocked' && s.info.approval ? approvalBody(s.info.approval) : meaningLine(lines, reason),
    booting: Boolean(s.info.restored) && !s.booted
  })
}

function setStatus(s: Session, status: TerminalStatus): void {
  if (s.info.status === status) return
  const previous = s.info.status
  const now = Date.now()
  const worked = now - (s.busySince || now)
  s.info.status = status
  if (status === 'working' && previous !== 'working') {
    s.busySince = now
    s.turn = false
    s.info.seen = false
  }
  if (status === 'blocked') s.info.seen = false
  if (status === 'done' || status === 'idle') s.booted = true
  trackAttention(s, status)
  publish(s)
  if ((status === 'blocked' || status === 'done') && !s.info.hidden) {
    emit('term:attention', { id: s.info.id, status })
    notify(s, status, worked)
  }
  if (status === 'done' || status === 'idle' || status === 'blocked') maybeDiscover(s, previous === 'working')
}

function evaluate(s: Session, now: number): void {
  if (s.info.status === 'exited') return
  if (s.exited) {
    s.source = 'exit'
    setStatus(s, 'exited')
    return
  }
  if (!isWin && !s.info.machine && now - s.processCheckedAt >= 1000) {
    s.processCheckedAt = now
    checkProcess(s)
  }
  const busy = s.info.status === 'working' || s.info.status === 'starting' || s.info.status === 'blocked'
  if (!s.dirty && !busy && now - s.lastOutput > QUIET_MS + 1000) return
  s.dirty = false
  const screen = s.screen.screen()
  if (s.identifyUntil > now && !s.info.agent) {
    const found = agentFromScreen(screen)
    if (found) applyAgent(s, found)
  }
  const agent = s.info.agent
  const verdict = withHook(classify(screen, agent), hookVerdict(s.hook, s.lastInput, now))
  s.verdict = verdict
  if (verdict?.state === 'working') s.turn = true
  if (s.info.status === 'working' && s.booted && s.busySince && now - s.busySince >= (hasAgent(s) ? 6000 : 3000))
    s.turn = true
  const next = step({
    prev: s.info.status,
    exited: false,
    verdict,
    sinceOutput: now - s.lastOutput,
    recentBytes: s.activity.sum(ACTIVE_MS, now),
    seen: s.info.seen,
    turn: s.turn
  })
  s.source = next.source
  const approval = next.status === 'blocked' ? parseApproval(screen.lines, agent) : undefined
  const approvalChanged = approval?.fingerprint !== s.info.approval?.fingerprint
  if (approvalChanged) s.info.approval = approval
  const limit = next.status === 'working' ? undefined : parseUsageLimit(screen.lines, agent)
  const limitChanged = !sameLimit(limit, s.info.limit)
  if (limitChanged) s.info.limit = limit && { ...limit, until: resetTime(limit, now) }
  const before = s.info.status
  setStatus(s, next.status)
  if (next.status === 'working' && unwritten(s) && now - s.lastDiscovery >= 3000) discover(s)
  if ((approvalChanged || limitChanged) && s.info.status === before) publish(s)
}

function readApproval(s: Session): Approval | undefined {
  const screen = s.screen.screen()
  if (classify(screen, s.info.agent)?.state !== 'blocked') return undefined
  return parseApproval(screen.lines, s.info.agent)
}

async function answerApproval(id: string, fingerprint: string, kind: ApprovalKind): Promise<ApprovalResult> {
  const s = sessions.get(id)
  if (!s || s.info.status === 'exited') return { ok: false, reason: 'unavailable' }
  await s.screen.flush()
  if (!sessions.has(id)) return { ok: false, reason: 'unavailable' }
  const approval = readApproval(s)
  const decision = guardAnswer(approval, fingerprint, kind)
  if (!decision.ok) return decision
  s.lastInput = Date.now()
  s.dirty = true
  s.pty.write(decision.keys)
  terminalEvents.emit('approval', { id, approval, kind })
  return { ok: true }
}

export const currentApproval = (id: string): Approval | undefined => {
  const s = sessions.get(id)
  return s && s.info.status !== 'exited' ? readApproval(s) : undefined
}

export const approveTerminal = answerApproval

export function applyHookState(id: string, state: HookMark['state']): void {
  const s = sessions.get(id)
  if (!s || s.info.status === 'exited') return
  s.hook = { state, at: Date.now() }
  if (state === 'working') s.turn = true
  s.dirty = true
}

setApprovalSource({ current: currentApproval, answer: answerApproval })

let loop: NodeJS.Timeout | undefined
function ensureLoop(): void {
  if (loop) return
  loop = setInterval(() => {
    const now = Date.now()
    for (const s of sessions.values()) {
      try {
        evaluate(s, now)
      } catch {}
    }
    if (!sessions.size && loop) {
      clearInterval(loop)
      loop = undefined
    }
  }, TICK_MS)
}

async function foregroundArgs(s: Session): Promise<string | undefined> {
  const tp = await run('ps', ['-o', 'tpgid=', '-p', String(s.pty.pid)], { timeout: 3000 })
  const pgid = tp.stdout.trim()
  if (!/^\d+$/.test(pgid) || pgid === '-1') return undefined
  const args = await run('ps', ['-o', 'args=', '-p', pgid], { timeout: 3000 })
  return args.stdout.trim() || undefined
}

function applyAgent(s: Session, detected: AgentId | undefined): void {
  const next = detected ?? builtinAgent(s.info.kind)
  if (next === s.info.agent) return
  if (s.info.kind === 'shell' && s.info.agentSession) s.info.agentSession = undefined
  s.info.agent = next
  s.agentSince = Date.now()
  publish(s)
  persistSoon()
  scheduleDiscovery(s)
}

function checkProcess(s: Session): void {
  let name: string | undefined
  try {
    name = s.pty.process
  } catch {
    return
  }
  if (name === s.process) return
  s.process = name
  const direct = agentFromBinary(name)
  if (direct) return applyAgent(s, direct)
  if (!name || SHELLS.test(name)) {
    s.identifyUntil = 0
    return applyAgent(s, undefined)
  }
  if (INTERPRETERS.test(name)) {
    s.identifyUntil = Date.now() + 30_000
    void foregroundArgs(s)
      .then((args) => {
        const found = agentFromArgs(args)
        if (found && s.process === name) applyAgent(s, found)
        return undefined
      })
      .catch(() => undefined)
    return
  }
  applyAgent(s, undefined)
}

function noteTask(info: TerminalInfo, opts?: Pick<TerminalCreate, 'model' | 'effort'>): void {
  if (info.taskKey && info.projectId && info.agent && !info.hidden && !info.machine)
    noteTaskSession({
      terminalId: info.id,
      taskKey: info.taskKey,
      projectId: info.projectId,
      agent: info.agent,
      startedAt: Date.parse(info.startedAt) || Date.now(),
      sessionId: info.agentSession,
      model: opts?.model,
      effort: opts?.effort
    })
}

const givenConversation = (s: Session): string | undefined =>
  s.info.agent && s.info.agent === s.info.kind ? s.conversation : undefined
const unwritten = (s: Session): boolean => !s.info.agentSession && Boolean(givenConversation(s))

function writtenSince(file: string, at: number): boolean {
  try {
    return fs.statSync(file).mtimeMs >= at
  } catch {
    return false
  }
}

function discover(s: Session, turnEnded = false): void {
  const agent = s.info.agent
  if (!agent || !DISCOVERABLE.includes(agent) || s.info.machine || !sessions.has(s.info.id)) return
  s.lastDiscovery = Date.now()
  const known = s.info.agentSession ?? givenConversation(s)
  const file = known && sessionFile(agent, s.info.cwd, known)
  if (known && file && !s.info.agentSession) return learnConversation(s, known)
  if (file && writtenSince(file, s.lastEnter)) return
  if (unwritten(s) && !(turnEnded && s.lastEnter)) return
  const others = [...sessions.values()].filter((o) => o !== s)
  const taken = new Set(others.flatMap((o) => [o.info.agentSession, o.conversation].filter((id) => id !== undefined)))
  const found = findSession(agent, s.info.cwd, s.agentSince, taken, known ? 'last' : 'first')
  if (found && found !== s.info.agentSession) learnConversation(s, found)
}

function learnConversation(s: Session, id: string): void {
  s.info.agentSession = id
  noteTask(s.info)
  publish(s)
  persistSoon()
}

function scheduleDiscovery(s: Session): void {
  for (const t of s.timers) clearTimeout(t)
  s.timers = []
  if (!s.info.agent || !DISCOVERABLE.includes(s.info.agent) || s.info.machine) return
  for (const sec of [4, 10, 20, 40, 60]) s.timers.push(setTimeout(() => discover(s), sec * 1000))
}

function maybeDiscover(s: Session, turnEnded: boolean): void {
  if (!s.info.agent || !DISCOVERABLE.includes(s.info.agent)) return
  if (!unwritten(s) && Date.now() - s.lastDiscovery < 10_000) return
  if (s.info.agent !== 'claude' && s.info.agentSession && Date.now() - s.agentSince > 30 * 60_000) return
  discover(s, turnEnded)
}

function checkName(name: string, selfId?: string): void {
  if (!NAME_RE.test(name))
    throw new Error(
      `Nazwa „${name}” jest nieprawidłowa: małe litery, cyfry, „-” i „_”, zaczyna się od litery, do 32 znaków.`
    )
  for (const s of sessions.values())
    if (s.info.id !== selfId && s.info.name === name)
      throw new Error(`Nazwa „${name}” jest już zajęta przez inny panel.`)
}

export async function sessionTrackerEnv(projectId?: string): Promise<Record<string, string>> {
  try {
    const preferred = projectId ? getProject(projectId).config.trackerId : undefined
    return await trackerEnv(preferred)
  } catch {
    return {}
  }
}

function launchLine(
  opts: TerminalCreate,
  remote: boolean,
  extraArgs: string[] = [],
  program?: string
): { line?: string; typePrompt: boolean } {
  if (opts.kind === 'shell' && opts.command) return { line: opts.command, typePrompt: false }
  const builtin = builtinAgent(opts.kind)
  if (builtin) {
    const spec = agentSpec(builtin)
    const resume = opts.resume && spec.resumeArgs ? spec.resumeArgs(opts.resume) : undefined
    const remoteFlags = opts.remoteControl ? spec.remoteArgs || [] : []
    const model = modelFor(builtin, opts.model, Boolean(resume), getSettings().defaultModels)
    const modelFlags = model && spec.modelArgs ? spec.modelArgs(model) : []
    const effortFlags = validEffort(opts.effort) && spec.effortArgs ? spec.effortArgs(opts.effort) : []
    const base = resume || spec.interactive(opts.prompt)
    const args = [...base, ...modelFlags, ...effortFlags, ...remoteFlags, ...extraArgs]
    const bin = program || (remote || which(spec.command) ? spec.command : resolveAgent(spec.id) || spec.command)
    const line = (isWin && bin !== spec.command ? '& ' : '') + [bin, ...args].map(remote ? posixQuote : quote).join(' ')
    return { line, typePrompt: Boolean(opts.prompt) && (Boolean(resume) || !base.length) }
  }
  const custom = customAgent(opts.kind)
  if (isCustomKind(opts.kind) && !custom)
    throw new Error('Nie ma takiego własnego agenta — sprawdź Ustawienia → Agenci.')
  if (custom) {
    const resumeId = opts.resume
    const resume =
      resumeId && custom.resumeArgs?.length ? custom.resumeArgs.map((a) => a.split('{id}').join(resumeId)) : undefined
    const args = resume || [...(custom.args || []), ...(opts.prompt ? [opts.prompt] : [])]
    const q = remote ? posixQuote : quote
    const line =
      (isWin && quote(custom.command) !== custom.command ? '& ' : '') + [custom.command, ...args].map(q).join(' ')
    return { line, typePrompt: Boolean(opts.prompt && resume) }
  }
  return { typePrompt: false }
}

function whenReady(s: Session, maxMs: number, fn: () => void): void {
  const start = Date.now()
  const tick = () => {
    if (!sessions.has(s.info.id) || s.exited) return
    const now = Date.now()
    if ((s.firstOutput && now - s.lastAny >= 300) || now - start >= maxMs) return fn()
    setTimeout(tick, 100)
  }
  setTimeout(tick, 150)
}

function conversationArgs(builtin: AgentId | undefined, args: string[]): { id?: string; args: string[] } {
  const flags = builtin && agentSpec(builtin).sessionArgs
  if (!flags) return { args }
  if (args.includes('--teleport')) return { args }
  const at = args.indexOf(flags('')[0])
  if (at >= 0) return { id: args[at + 1], args }
  const id = randomUUID()
  return { id, args: [...args, ...flags(id)] }
}

interface Extra {
  restored?: boolean
  session?: string
  conversation?: string
  attach?: boolean
  hint?: string
  args?: string[]
  exitAfter?: boolean
  brief?: boolean
  script?: string
  program?: string
}

function wslFor(opts: TerminalCreate): { file: string; args: string[] } | undefined {
  try {
    const setting = opts.projectId ? getProject(opts.projectId).config.wsl : undefined
    return setting && wslAllowed(getSettings().experimental, setting) ? wslSpawn(setting, opts.cwd) : undefined
  } catch {
    return undefined
  }
}

const keepTool = (): string | undefined => (process.platform === 'win32' ? undefined : which('tmux'))

const keptCommand = async (args: string[]): Promise<boolean> => {
  const tmux = keepTool()
  return tmux ? (await run(tmux, args, { timeout: 10_000 })).code === 0 : false
}

export async function keptAlive(): Promise<Set<string>> {
  const tmux = keepTool()
  if (!tmux) return new Set()
  const listed = await run(tmux, tmuxList(), { timeout: 10_000 })
  return new Set(listed.code === 0 ? parseKept(listed.stdout) : [])
}

function projectAutomation(projectId?: string): ProjectAutomation {
  try {
    return normalizeAutomation(projectId ? getProject(projectId).config.automation : undefined)
  } catch {
    return DEFAULT_AUTOMATION
  }
}

const paneSize = (value: number | undefined, fallback: number): number =>
  Number.isInteger(value) && (value as number) > 0 && (value as number) <= 1000 ? (value as number) : fallback

export async function createTerminal(input: TerminalCreate, extra: Extra = {}): Promise<TerminalInfo> {
  const { spawn } = await loadPty()
  const automation = projectAutomation(input.projectId)
  const opts: TerminalCreate = { ...input, prompt: withAutomation(input.prompt, automation) }
  const trackerVars = await sessionTrackerEnv(opts.projectId)
  const settings = getSettings()
  const machine = opts.machine
    ? settings.machines.find((m) => m.id === opts.machine || m.label === opts.machine)
    : undefined
  if (opts.machine && !machine) throw new Error(`Nie ma maszyny „${opts.machine}” w Ustawieniach.`)
  const id = opts.id && !sessions.has(opts.id) && /^[\w-]{4,64}$/.test(opts.id) ? opts.id : randomUUID()
  let name = opts.name?.trim() || undefined
  if (name) {
    try {
      checkName(name)
    } catch (error) {
      if (!extra.restored) throw error
      name = undefined
    }
  }
  const builtin = builtinAgent(opts.kind)
  const custom = customAgent(opts.kind)
  const wsl = !machine && isWin ? wslFor(opts) : undefined
  const here = builtin && !machine && !wsl && !extra.attach && !extra.args
  const mcp = here ? sessionMcpFor(builtin, opts.cwd) : NO_SESSION_MCP
  const ownArgs = extra.args ?? mcp.args
  const fresh = !machine && !wsl && !extra.attach && !opts.resume
  const started = fresh ? conversationArgs(builtin, ownArgs) : { id: extra.conversation, args: ownArgs }
  const launched = extra.attach
    ? { typePrompt: false }
    : launchLine(opts, Boolean(machine) || Boolean(wsl), started.args, extra.program)
  const launch = launched.line && extra.exitAfter ? { ...launched, line: `${launched.line}; exit` } : launched
  const info: TerminalInfo = {
    id,
    kind: opts.kind,
    title: opts.title || (builtin ? agentSpec(builtin).name : custom?.name || path.basename(opts.cwd) || 'Terminal'),
    cwd: opts.cwd,
    projectId: opts.projectId,
    taskKey: opts.taskKey,
    status: 'starting',
    startedAt: new Date().toISOString(),
    seen: false,
    agent: builtin,
    agentSession: opts.resume ?? extra.session,
    name,
    worktree: opts.worktree,
    machine: machine?.id,
    restored: extra.restored || undefined,
    hidden: opts.hidden || undefined
  }
  const bin = paneBinDir()
  const env = {
    ...process.env,
    ...trackerVars,
    ...mcp.env,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    ...withLegacyEnv({ SKRIBLY_TERMINAL: id }),
    ...(settings.systemCertificates !== false ? { NODE_USE_SYSTEM_CA: '1' } : {}),
    ...(isDefaultAutomation(automation) ? {} : { SKRIBLY_AUTOMATION: automationEnv(automation) }),
    ...(bin ? { PATH: [bin, process.env.PATH || ''].join(path.delimiter) } : {})
  } as Record<string, string>
  const cols = paneSize(opts.cols, 120)
  const rows = paneSize(opts.rows, 32)
  const own = shell(Boolean(builtin || opts.hidden))
  let file = own.file
  let args = extra.script ? [...own.args, '-i', '-c', extra.script] : own.args
  let cwd = opts.cwd || os.homedir()
  if (machine) {
    file = which('ssh') || 'ssh'
    args = ['-t', machine.host, `cd ${posixQuote(opts.cwd)} 2>/dev/null || cd; exec "$SHELL" -l`]
    cwd = os.homedir()
  } else if (wsl) {
    file = wsl.file
    args = wsl.args
    cwd = os.homedir()
  } else if (workingFolderMissing(opts.cwd, false, (folder) => fs.existsSync(folder))) {
    info.cwdMissing = true
    cwd = os.homedir()
  }
  let kept = false
  if (!machine && settings.keepSessions && !extra.brief) {
    const tmux = keepTool()
    if (tmux) {
      const names = Object.keys(env).filter((n) => n.startsWith('SKRIBLY_') || n in trackerVars || n in mcp.env)
      const ready = await run(tmux, tmuxServerSetup(names), { timeout: 10_000 })
      if (ready.code === 0) {
        file = tmux
        args = tmuxAttach(id, cwd)
        kept = true
      }
    }
  }
  refuseWhenQuitting()
  const pty = spawn(file, args, { name: 'xterm-256color', cols, rows, cwd, env })
  const now = Date.now()
  const session: Session = {
    info,
    kept,
    brief: extra.brief,
    pty,
    tape: new TerminalTape(cols, rows),
    received: 0,
    screen: new ScreenTracker(cols, rows),
    activity: new ActivityWindow(),
    lastOutput: now,
    lastAny: now,
    lastInput: 0,
    dirty: true,
    turn: false,
    booted: false,
    exited: false,
    source: 'none',
    processCheckedAt: 0,
    identifyUntil: 0,
    agentSince: now,
    lastDiscovery: 0,
    conversation: started.id,
    lastEnter: 0,
    timers: []
  }
  sessions.set(id, session)
  noteTask(info, opts)
  ensureLoop()

  if (extra.hint) {
    const text = `\x1b[2m${extra.hint}\x1b[0m\r\n`
    session.tape.write(text)
    session.screen.write(text)
  }

  const replaced = () => sessions.has(id) && sessions.get(id) !== session
  pty.onData((data) => {
    if (replaced()) return
    const t = Date.now()
    session.tape.write(data)
    session.received += data.length
    session.screen.write(data)
    session.firstOutput ??= t
    session.lastAny = t
    const echo = t - session.lastInput < 150 && data.length < 1024
    if (!echo) {
      session.lastOutput = t
      session.activity.add(data.length, t)
    }
    session.dirty = true
    emit('term:data', { id, data })
    terminalEvents.emit('data', id)
  })
  pty.onExit(({ exitCode }) => {
    session.exited = true
    if (replaced()) return
    session.info.exitCode = exitCode
    for (const t of session.timers) clearTimeout(t)
    evaluate(session, Date.now())
    emit('term:exit', { id, exitCode })
    terminalEvents.emit('exit', { id, exitCode })
    persistSoon()
  })

  if (launch.line) {
    const line = launch.line
    whenReady(session, machine || wsl ? 15_000 : 3000, () => {
      try {
        pty.write(line + '\r')
        const typed = opts.prompt
        if (launch.typePrompt && typed) setTimeout(() => sessions.has(id) && sendText(id, typed), 2500)
      } catch {}
    })
  }
  scheduleDiscovery(session)
  publish(session)
  persistSoon()
  return { ...info }
}

export const listTerminals = (): TerminalInfo[] => [...sessions.values()].map((s) => Object.assign({}, s.info))

export const getTerminal = (id: string): TerminalInfo | undefined => {
  const s = sessions.get(id)
  return s ? { ...s.info } : undefined
}

function get(id: string): Session {
  const session = sessions.get(id)
  if (!session) throw new Error('Terminal został zamknięty.')
  return session
}

export function writeTerminal(id: string, data: string): void {
  const s = get(id)
  s.lastInput = Date.now()
  if (data.includes('\r')) s.lastEnter = s.lastInput
  s.pty.write(data)
}

export const lastInputAt = (id: string): number => sessions.get(id)?.lastInput ?? 0

export function armLimitResume(id: string, armed: boolean): void {
  const s = get(id)
  if (!s.info.limit) return
  s.info.limit = { ...s.info.limit, armed: armed || undefined }
  publish(s)
}

export function sendText(id: string, text: string): void {
  const s = get(id)
  s.lastInput = Date.now()
  s.lastEnter = s.lastInput
  s.pty.write(`\x1b[200~${text}\x1b[201~`)
  setTimeout(() => {
    if (sessions.has(id)) s.pty.write('\r')
  }, 60)
}

export function readyForText(id: string): boolean {
  const s = sessions.get(id)
  if (!s || s.exited || !s.info.agent || s.info.limit) return false
  if (s.info.status !== 'idle' && s.info.status !== 'done') return false
  const verdict = classify(s.screen.screen(), s.info.agent)
  if (verdict && verdict.state !== 'idle') return false
  if (isWin || s.kept) return true
  try {
    return !SHELLS.test(s.pty.process)
  } catch {
    return false
  }
}

export function setPaneMessages(id: string, messages: PaneMessage[]): void {
  const s = sessions.get(id)
  if (!s || (!messages.length && !s.info.messages)) return
  s.info.messages = messages.length ? messages : undefined
  publish(s)
}

export function broadcast(ids: string[], text: string): void {
  for (const id of ids) if (sessions.has(id)) sendText(id, text)
}

export function resizeTerminal(id: string, cols: number, rows: number): void {
  const s = sessions.get(id)
  if (!s || !Number.isInteger(cols) || !Number.isInteger(rows) || cols <= 0 || rows <= 0) return
  cols = Math.min(cols, 1000)
  rows = Math.min(rows, 1000)
  try {
    s.pty.resize(cols, rows)
  } catch {}
  s.tape.resize(cols, rows)
  s.screen.resize(cols, rows)
  s.dirty = true
}

function endTerminal(id: string, detach: boolean): void {
  const s = sessions.get(id)
  if (!s) return
  if (s.kept && !detach) void keptCommand(tmuxKill(id))
  for (const t of s.timers) clearTimeout(t)
  sessions.delete(id)
  forgetAttention(id)
  forgetPark(id)
  try {
    s.pty.kill()
  } catch {}
  try {
    s.screen.dispose()
  } catch {}
  persistSoon()
}

export function killTerminal(id: string, detach = false): void {
  if (!sessions.has(id)) return
  closeSessionWindow(id)
  endTerminal(id, detach)
}

export async function restartTerminal(id: string, opts: TerminalCreate, hint: string): Promise<TerminalInfo> {
  const { kept } = get(id)
  const park = listParks()[id]
  endTerminal(id, true)
  if (kept) await keptCommand(tmuxKill(id))
  const info = await createTerminal({ ...opts, id }, { hint })
  if (park) setPark(id, park)
  return info
}

export const terminalPreviews = (): TerminalPreview[] =>
  [...sessions.values()]
    .filter((s) => !s.info.hidden)
    .map((s) => ({ id: s.info.id, lines: previewLines(s.screen.screen().lines) }))

export const terminalBuffer = (id: string): TapePart[] => sessions.get(id)?.tape.parts() ?? []

export function markSeen(id: string): void {
  const s = sessions.get(id)
  if (!s) return
  s.info.seen = true
  seenAttention(id)
  if (s.info.status === 'done') setStatus(s, 'idle')
}

export function markUnseen(id: string): void {
  const s = sessions.get(id)
  if (!s || s.info.hidden || !hasAgent(s) || s.info.status === 'working' || s.info.status === 'starting') return
  s.info.seen = false
  unseenAttention(id, meaningLine(s.screen.screen().lines))
  publish(s)
}

function clipUnits(text: string, max: number): string {
  const cut = text.slice(0, max)
  const last = cut.charCodeAt(cut.length - 1)
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut
}

export function renameTerminal(id: string, title: string): TerminalInfo {
  const s = get(id)
  s.info.title = (typeof title === 'string' ? clipUnits(title.trim(), 80) : '') || s.info.title
  publish(s)
  persistSoon()
  return { ...s.info }
}

export function setTerminalName(id: string, name: string | undefined): TerminalInfo {
  const s = get(id)
  const clean = name?.trim() || undefined
  if (clean) checkName(clean, id)
  s.info.name = clean
  publish(s)
  persistSoon()
  return { ...s.info }
}

export function readTerminal(id: string, lines = 60): string {
  const count = typeof lines === 'number' && Number.isFinite(lines) ? lines : 60
  return get(id).screen.text(Math.max(1, Math.min(count, 5000)))
}

export const settleTerminal = async (id: string): Promise<void> => sessions.get(id)?.screen.flush()

export function outputMark(id: string): number {
  return get(id).received
}

const ESC = String.fromCharCode(27)
const BEL = String.fromCharCode(7)
const ANSI = new RegExp(
  `${ESC}\\[[0-?]*[ -/]*[@-~]|${ESC}\\][^${BEL}${ESC}]*(${BEL}|${ESC}\\\\)|${ESC}[@-Z\\\\-_]|\\r`,
  'g'
)

export function outputSince(id: string, mark: number): string {
  const s = get(id)
  return s.tape.tail(s.received - mark).replace(ANSI, '')
}

export function explainTerminal(id: string): DetectionExplain {
  const s = get(id)
  evaluate(s, Date.now())
  const lines = s.screen.screen().lines
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  const since = Date.now() - s.lastOutput
  return {
    id,
    status: s.info.status,
    agent: s.info.agent,
    source: s.source,
    rule:
      s.verdict?.rule ??
      (s.source === 'activity'
        ? `activity: ostatnie wyjście ${since} ms temu (pracuje < ${ACTIVE_MS} ms, cisza ≥ ${QUIET_MS} ms)`
        : undefined),
    process: s.process,
    screen: lines.slice(-24)
  }
}

interface SavedSession {
  id: string
  kind: SessionKind
  cwd: string
  projectId?: string
  taskKey?: string
  title: string
  name?: string
  agent?: AgentId
  agentSession?: string
  conversation?: string
  worktree?: string
  machine?: string
}

let persistTimer: NodeJS.Timeout | undefined
let frozen = false
let lastSaved = ''
let unrestored = false

export function holdSavedSessions(): void {
  unrestored = true
}

function savedSessions(): SavedSession[] {
  const saved = readJson<SavedSession[]>('sessions', [])
  return Array.isArray(saved) ? saved : []
}

function persistNow(): void {
  if (frozen) return
  clearTimeout(persistTimer)
  const list: SavedSession[] = [...sessions.values()]
    .filter((s) => !s.info.hidden && !s.brief)
    .map(({ info: i, conversation }) => ({
      id: i.id,
      kind: i.kind,
      cwd: i.cwd,
      projectId: i.projectId,
      taskKey: i.taskKey,
      title: i.title,
      name: i.name,
      agent: i.agent,
      agentSession: i.agentSession,
      conversation: i.agentSession ? undefined : conversation,
      worktree: i.worktree,
      machine: i.machine
    }))
  if (unrestored) list.push(...savedSessions().filter((s) => s?.id && !sessions.has(s.id)))
  const json = JSON.stringify(list)
  if (json === lastSaved) return
  try {
    writeJson('sessions', list)
    lastSaved = json
  } catch {}
}

function persistSoon(): void {
  if (frozen) return
  clearTimeout(persistTimer)
  persistTimer = setTimeout(persistNow, 1000)
}

export async function restoreSessions(): Promise<number> {
  const saved = savedSessions()
  if (!saved.length || !getSettings().restoreSessions) unrestored = false
  if (!saved.length) return 0
  if (!getSettings().restoreSessions) {
    writeJson('sessions', [])
    return 0
  }
  const machines = getSettings().machines
  const alive = getSettings().keepSessions ? await keptAlive() : new Set<string>()
  let count = 0
  await eachSequential(saved, async (s) => {
    if (!s?.id || sessions.has(s.id)) return
    try {
      if (alive.has(s.id) && !s.machine && fs.existsSync(s.cwd)) {
        await createTerminal(
          {
            kind: s.kind,
            cwd: s.cwd,
            projectId: s.projectId,
            taskKey: s.taskKey,
            title: s.title,
            name: s.name,
            worktree: s.worktree,
            id: s.id
          },
          {
            restored: true,
            attach: true,
            session: s.kind === s.agent ? s.agentSession : undefined,
            conversation: s.conversation
          }
        )
        count++
        return
      }
      const machine = s.machine && machines.some((m) => m.id === s.machine) ? s.machine : undefined
      const cwd = s.cwd
      const agentKind: SessionKind | undefined = s.kind !== 'shell' ? s.kind : s.agent
      const builtin = agentKind ? builtinAgent(agentKind) : undefined
      const begun = builtin && s.conversation && sessionFile(builtin, cwd, s.conversation) ? s.conversation : undefined
      const conversation = s.agentSession ?? begun
      const canResume = Boolean(
        conversation &&
        agentKind &&
        !machine &&
        (builtin ? agentSpec(builtin).resumeArgs : customAgent(agentKind)?.resumeArgs?.length)
      )
      const base = {
        cwd,
        projectId: s.projectId,
        taskKey: s.taskKey,
        title: s.title,
        name: s.name,
        worktree: s.worktree,
        id: s.id
      }
      if (canResume && agentKind) {
        const label = builtin ? agentSpec(builtin).name : customAgent(agentKind)?.name || agentKind
        await createTerminal(
          { ...base, kind: agentKind, resume: conversation },
          {
            restored: true,
            hint: `Skribly: wznawiam sesję ${label} po restarcie aplikacji (${(conversation ?? '').slice(0, 8)}…).`
          }
        )
      } else {
        const label = agentKind
          ? builtin
            ? agentSpec(builtin).name
            : customAgent(agentKind)?.name || agentKind
          : undefined
        const command = builtin ? agentSpec(builtin).command : agentKind ? customAgent(agentKind)?.command : undefined
        const hint = label
          ? `Skribly: panel odtworzony po restarcie. Działał tu ${label} — uruchom go ponownie poleceniem: ${command || label}`
          : 'Skribly: terminal odtworzony po restarcie — poprzedni proces nie przetrwał zamknięcia aplikacji.'
        await createTerminal({ ...base, kind: 'shell', machine }, { restored: true, hint })
      }
      count++
    } catch {}
  })
  unrestored = false
  persistNow()
  return count
}

export function killAll(): void {
  persistNow()
  freezeAttention()
  freezeParks()
  frozen = true
  for (const id of Array.from(sessions.keys())) killTerminal(id, true)
}

export const terminalProcesses = (): Array<{ info: TerminalInfo; pid: number | null }> =>
  [...sessions.values()].map((s) => ({
    info: Object.assign({}, s.info),
    pid: s.exited || !s.pty.pid ? null : s.pty.pid
  }))
