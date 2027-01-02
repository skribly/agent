/*
 * Runs coding agents in headless child processes and streams their chat output.
 * It builds agent commands, manages process lifecycle, and forwards session events to the application.
 * Runs an agent without an interface: one message, the answer as a stream. Chat, multi-agent pipelines and the commit
 * improve step use it. Agents with JSON output (Claude, Codex, Cursor, Antigravity) give events (text, tools, the session id to continue
 * with), the others plain text. A line of plain text that happens to be valid JSON ("null", "42") stays text. Agent formats
 * differ and change, so lines are read defensively. Codex sends a command twice (item.started and item.completed), shown
 * once, at the start. What a run used is read from its last line: Claude Code names its models there, Codex does not, so
 * its tokens have no price. Tracker accounts from the settings are offered to the agent's skills, preferring the one assigned to
 * the project the agent works in. A TodoWrite payload is kept whole so the session bar can read the agent's task list. A
 * subagent call carries its task and kind, and every tool result gives a tool-end event, so the bar can list subagents.
 * The caller can give a function that hides secrets; it runs before a detail, a title or an error is shortened, so a value
 * cut in half does not slip past it.
 * On Windows an agent installed by npm (a `.cmd` shim) is started as node with the shim's script (windowsCommand in
 * env.ts), so a prompt with `&`, `|` or line breaks reaches it whole; another batch file runs through an escaped cmd.exe
 * line, which refuses a prompt with a line break. For Claude Code and Codex that prompt is then sent through standard
 * input instead (stdinPromptArgs), so a multi-line prompt also works with a batch file that is not such a shim.
 * Cursor gets `--trust`, because its question about a new folder has no answer without a terminal; a version that does not
 * know the flag is started again without it. An agent with JSON output that writes nothing for a minute gets a notice in
 * the chat (SILENT_HINT), since it may wait for a sign-in that only a terminal shows.
 * Antigravity has no mode that answers a short text without leave to edit files, so a run that may not edit and asks for
 * no mode (a commit message, a tour of a pull request) starts in an empty folder, which is removed afterwards,
 * unless the caller says that the agent has to read the project (readsFolder).
 * Quitting the app ends a run (children.ts), and such a run never settles: a half answer must not be saved as the result
 * of a pipeline step, so the run stays open on disk and the next start marks it as interrupted. When the folder of a run
 * is gone, the system blames the agent's program, so the error is replaced with one that names the folder. A run with a
 * watchId also tells the watch over sessions (work-feed.ts) when it starts and ends and hands it the lines of the stream.
 */
import { spawn } from 'node:child_process'
import type { PermissionMode } from '@shared/permission-mode'
import { agentAllowed, capPermissionMode } from '@shared/agent-policy'
import { allowsEdits, fitPermissionMode, resolvePermissionMode } from '@shared/permission-mode'
import { effectivePolicy } from './agent-policy'
import type { AgentId, ChatEvent, UsageRow } from '@shared/types'
import { TODO_TOOL_NAMES } from '@shared/agent-todos'
import { isSubagentTool, subagentCall } from '@shared/subagents'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { agentPath, agentSpec } from './agents'
import { antigravityEvents, isRefusal, outcomeOf, REFUSAL_HINT, type AntigravityLine } from './antigravity-stream'
import { claimSession } from './native-sessions'
import { listProjects } from './projects'
import { sessionMcpFor } from './session-mcp'
import { trackerEnv } from './trackers/env'
import { workFeed } from './work-feed'
import { isQuitting, startChild } from '../children'
import { runsThroughCmd, windowsCommand } from '../env'
import { stdinPromptArgs } from '@shared/win-cmd'

async function agentTrackerEnv(cwd: string): Promise<Record<string, string>> {
  try {
    const project = listProjects()
      .filter((p) => cwd === p.path || cwd.startsWith(p.path + path.sep))
      .toSorted((a, b) => b.path.length - a.path.length)[0]
    return await trackerEnv(project?.config.trackerId)
  } catch {
    return {}
  }
}

export interface HeadlessOptions {
  agent: AgentId
  cwd: string
  prompt: string
  allowEdits: boolean
  permissionMode?: PermissionMode
  sessionId?: string
  model?: string
  effort?: string
  addDirs?: string[]
  timeoutMs?: number
  onEvent?: (event: ChatEvent) => void
  signal?: AbortSignal
  env?: Record<string, string>
  hide?: (text: string) => string
  watchId?: string
  watchTitle?: string
  withoutTrust?: boolean
  readsFolder?: boolean
}

export function withOptions(
  agent: AgentId,
  args: string[],
  opts: Pick<HeadlessOptions, 'model' | 'effort' | 'addDirs'>
): string[] {
  const spec = agentSpec(agent)
  const extra = [
    ...(opts.model && spec.modelArgs ? spec.modelArgs(opts.model) : []),
    ...(opts.effort && spec.effortArgs ? spec.effortArgs(opts.effort) : []),
    ...(opts.addDirs?.length && agent === 'claude' ? ['--add-dir', ...opts.addDirs] : []),
    ...(agent === 'antigravity' ? (opts.addDirs ?? []).flatMap((dir) => ['--add-dir', dir]) : [])
  ]
  const at = args[0] === 'exec' || args[0] === 'run' ? 1 : 0
  return [...args.slice(0, at), ...extra, ...args.slice(at)]
}

export interface HeadlessResult {
  text: string
  sessionId?: string
  code: number
}

type Hide = (text: string) => string

const same: Hide = (text) => text

const short = (value: unknown, hide: Hide, max = 160): string => {
  const text = hide(typeof value === 'string' ? value : JSON.stringify(value ?? ''))
  return text.length > max ? text.slice(0, max) + '…' : text
}

const toolDetail = (name: string, input: unknown, hide: Hide): string => {
  if (TODO_TOOL_NAMES.has(name)) return hide(JSON.stringify(input ?? {}))
  const fields =
    input && typeof input === 'object'
      ? (input as { command?: string; file_path?: string; pattern?: string })
      : undefined
  return short(fields?.command || fields?.file_path || fields?.pattern || input, hide)
}

interface StreamBlock {
  type?: string
  text?: string
  id?: string
  tool_use_id?: string
  is_error?: boolean
  name: string
  input?: { command?: string; file_path?: string; pattern?: string }
}

interface StreamItem {
  type?: string
  text?: string
  message?: string
  command?: string
  changes?: Array<{ path: string }>
}

interface ModelUse {
  contextWindow?: number
  inputTokens?: number
  outputTokens?: number
  cacheReadInputTokens?: number
  cacheCreationInputTokens?: number
}

interface StreamLine extends AntigravityLine {
  type?: string
  subtype?: string
  model?: string
  session_id?: string
  slash_commands?: unknown
  plugins?: unknown
  message?: { content?: StreamBlock[] } | string
  tool_call?: Record<string, { args?: { path?: string; command?: string } } | undefined>
  usage?: {
    input_tokens?: number
    output_tokens?: number
    cached_input_tokens?: number
    cache_read_input_tokens?: number
    cache_creation_input_tokens?: number
  }
  modelUsage?: Record<string, ModelUse | undefined>
  total_cost_usd?: number
  item?: StreamItem
  msg?: StreamItem
}

const amount = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0

const modelRows = (use: StreamLine['modelUsage']): UsageRow[] =>
  Object.entries(use ?? {})
    .map(([model, m]) => ({
      agent: 'claude' as const,
      model,
      input: amount(m?.inputTokens),
      output: amount(m?.outputTokens),
      cacheWrite: amount(m?.cacheCreationInputTokens),
      cacheRead: amount(m?.cacheReadInputTokens)
    }))
    .filter((row) => row.input + row.output + row.cacheWrite + row.cacheRead > 0)

function codexRow(usage: NonNullable<StreamLine['usage']>): UsageRow {
  const cacheRead = Math.min(amount(usage.cached_input_tokens), amount(usage.input_tokens))
  return {
    agent: 'codex',
    model: '',
    input: amount(usage.input_tokens) - cacheRead,
    output: amount(usage.output_tokens),
    cacheWrite: 0,
    cacheRead
  }
}

export function parseLine(line: string, hide: Hide = same): ChatEvent[] {
  let obj: StreamLine | undefined
  try {
    obj = JSON.parse(line) as StreamLine | undefined
  } catch {
    obj = undefined
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj))
    return line.trim() ? [{ t: 'text', text: hide(line) + '\n' }] : []
  if (!obj.type && obj.event) return antigravityEvents(obj, hide)
  const out: ChatEvent[] = []
  if (obj.type === 'system' && obj.subtype === 'init')
    return [
      {
        t: 'init',
        model: obj.model,
        sessionId: obj.session_id,
        commands: Array.isArray(obj.slash_commands) ? (obj.slash_commands as string[]) : undefined,
        plugins: Array.isArray(obj.plugins) ? (obj.plugins as unknown[]).length : undefined
      }
    ]
  if (obj.type === 'assistant' && typeof obj.message === 'object' && obj.message?.content) {
    for (const block of obj.message.content) {
      if (block.type === 'text' && block.text) out.push({ t: 'text', text: hide(block.text) })
      if (block.type === 'tool_use')
        out.push({
          t: 'tool',
          name: block.name,
          detail: toolDetail(block.name, block.input, hide),
          ...(block.id && isSubagentTool(block.name) ? { id: block.id, subagent: subagentCall(block.input, hide) } : {})
        })
    }
    return out
  }
  if (obj.type === 'user' && typeof obj.message === 'object' && Array.isArray(obj.message?.content)) {
    for (const block of obj.message.content)
      if (block?.type === 'tool_result' && block.tool_use_id)
        out.push({ t: 'tool-end', id: block.tool_use_id, failed: block.is_error === true })
    return out
  }
  if (obj.type === 'tool_call' && obj.subtype === 'started') {
    const call = obj.tool_call || {}
    const name = Object.keys(call)[0] || 'narzędzie'
    return [
      {
        t: 'tool',
        name: name.replace(/ToolCall$/, ''),
        detail: short(call[name]?.args?.path || call[name]?.args?.command || call[name]?.args, hide)
      }
    ]
  }
  if (obj.type === 'result') {
    const usage = obj.usage || {}
    const tokens =
      (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0)
    const window = Object.values(obj.modelUsage || {})[0]?.contextWindow
    const rows = modelRows(obj.modelUsage)
    return [
      {
        t: 'done',
        sessionId: obj.session_id,
        cost: obj.total_cost_usd,
        tokens: tokens || undefined,
        contextWindow: window,
        ...(rows.length ? { usage: rows } : {})
      }
    ]
  }
  if (obj.type === 'turn.completed') return obj.usage ? [{ t: 'done', usage: [codexRow(obj.usage)] }] : []
  if (obj.type === 'thread.started') return []
  const item = obj.item || obj.msg
  if (item) {
    if ((item.type === 'agent_message' || item.type === 'assistant_message') && (item.text || item.message))
      out.push({ t: 'text', text: hide((item.text || item.message) as string) })
    const finished = obj.type === 'item.completed' || obj.type === 'item.updated'
    if ((item.type === 'command_execution' && !finished) || item.type === 'exec_command_begin')
      out.push({ t: 'tool', name: 'shell', detail: short(item.command, hide) })
    if (item.type === 'file_change')
      out.push({ t: 'tool', name: 'edycja', detail: short((item.changes || []).map((c) => c.path).join(', '), hide) })
    if (item.type === 'error') out.push({ t: 'error', message: short(item.message, hide, 400) })
  }
  if (obj.type === 'error') out.push({ t: 'error', message: short(obj.message, hide, 400) })
  return out
}

export const SILENT_HINT =
  'Agent od minuty nic nie odpowiada. Może czekać na logowanie albo na zgodę na pracę w tym folderze, a czat tego nie pokaże. Zatrzymaj wiadomość i uruchom tego agenta w terminalu w tym folderze, żeby to sprawdzić.'

const SILENT_AFTER = 60_000

const refusesTrust = (stderr: string): boolean =>
  /(?:unknown|unexpected|unrecognized|invalid)[^\n]*--trust/i.test(stderr)

const active = new Map<AgentId, number>()

export const headlessRuns = (agent: AgentId): number => active.get(agent) ?? 0

const countRun = (agent: AgentId, by: 1 | -1): void => void active.set(agent, headlessRuns(agent) + by)

export async function runHeadless(opts: HeadlessOptions): Promise<HeadlessResult> {
  const spec = agentSpec(opts.agent)
  const file = agentPath(opts.agent)
  const policy = effectivePolicy(opts.cwd)
  if (!agentAllowed(opts.agent, policy)) throw new Error('Ten agent jest niedozwolony przez politykę uprawnień.')
  const hide = opts.hide ?? same
  const mode = fitPermissionMode(capPermissionMode(resolvePermissionMode(opts), policy.maxPermissionMode), opts.agent)
  const asked = opts.permissionMode ? mode : undefined
  const mcp = sessionMcpFor(opts.agent, opts.cwd, { ...process.env, ...opts.env })
  const args = [
    ...withOptions(opts.agent, spec.headlessArgs(opts.prompt, allowsEdits(mode), opts.sessionId, asked), opts).filter(
      (arg) => !opts.withoutTrust || arg !== '--trust'
    ),
    ...mcp.args
  ]
  const trackerVars = await agentTrackerEnv(opts.cwd)
  const away =
    opts.agent === 'antigravity' && !opts.readsFolder && !asked && !allowsEdits(mode) && fs.existsSync(opts.cwd)
      ? fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-text-'))
      : undefined
  const leave = () => away && fs.rmSync(away, { recursive: true, force: true, maxRetries: 3 })
  const viaStdin =
    runsThroughCmd(file) && /[\r\n]/.test(opts.prompt) ? stdinPromptArgs(opts.agent, args, opts.prompt) : undefined
  const command = windowsCommand(file, viaStdin ?? args)
  return new Promise((resolve, reject) => {
    if (isQuitting()) return
    const child = startChild(() =>
      spawn(command.file, command.args, {
        cwd: away ?? opts.cwd,
        env: { ...process.env, ...trackerVars, ...opts.env, ...mcp.env, NO_COLOR: '1', FORCE_COLOR: '0' },
        windowsHide: true,
        windowsVerbatimArguments: command.windowsVerbatimArguments
      })
    )
    if (viaStdin) child.stdin.end(opts.prompt)
    else child.stdin.end()
    let text = ''
    let sessionId = opts.sessionId
    let claimed = false
    let summary: Extract<ChatEvent, { t: 'done' }> = { t: 'done' }
    let pending = ''
    let stderr = ''
    let refused = false
    let outcome: ReturnType<typeof outcomeOf>
    const timer = setTimeout(() => child.kill(), opts.timeoutMs ?? 30 * 60_000)
    const silence = spec.json
      ? setTimeout(() => opts.onEvent?.({ t: 'error', message: SILENT_HINT }), SILENT_AFTER)
      : undefined
    const onAbort = () => child.kill()
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    const dropAbort = () => opts.signal?.removeEventListener('abort', onAbort)
    if (opts.signal?.aborted) child.kill()
    const handle = (events: ChatEvent[]) => {
      for (const event of events) {
        if (event.t === 'text') text += event.text
        if (event.t === 'init') sessionId ??= event.sessionId
        if (event.t === 'error' && event.message === REFUSAL_HINT) {
          if (refused) continue
          refused = true
        }
        if (event.t === 'done' && event.sessionId) sessionId = event.sessionId
        if (event.t === 'done') summary = event
        else opts.onEvent?.(event)
      }
    }
    const read = (line: string) => {
      const events = parseLine(line, hide)
      if (opts.agent === 'antigravity') outcome = outcomeOf(line) ?? outcome
      const answer = text.trim() ? '' : (outcome?.answer ?? '')
      handle(answer ? [{ t: 'text', text: hide(answer) }, ...events] : events)
    }
    child.stdout.on('data', (chunk: Buffer) => {
      clearTimeout(silence)
      if (!spec.json) {
        const s = hide(chunk.toString())
        text += s
        opts.onEvent?.({ t: 'text', text: s })
        return
      }
      pending += chunk.toString()
      const lines = pending.split('\n')
      pending = lines.pop() || ''
      for (const line of lines) {
        if (opts.watchId) workFeed.emit('line', opts.watchId, hide(line))
        const own = claimed ? undefined : /"(?:session_id|thread_id)"\s*:\s*"([^"]+)"/.exec(line)
        if (own) claimSession(own[1])
        claimed ||= Boolean(own)
        const thread = /"thread_id"\s*:\s*"([^"]+)"/.exec(line)
        if (thread) sessionId = thread[1]
        read(line)
      }
    })
    child.stderr.on('data', (d) => (stderr += d.toString()))
    child.on('error', (err) => {
      clearTimeout(timer)
      clearTimeout(silence)
      dropAbort()
      leave()
      const gone = (err as NodeJS.ErrnoException).code === 'ENOENT' && !fs.existsSync(opts.cwd)
      reject(gone ? new Error(`Folder, w którym miał działać agent, już nie istnieje: ${opts.cwd}`) : err)
    })
    child.once('spawn', () => {
      countRun(opts.agent, 1)
      if (opts.watchId) workFeed.emit('start', opts.watchId, opts.cwd, opts.watchTitle)
      child.once('close', () => {
        countRun(opts.agent, -1)
        if (opts.watchId) workFeed.emit('end', opts.watchId)
      })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      clearTimeout(silence)
      dropAbort()
      leave()
      if (isQuitting()) return
      if (code && !text && !opts.withoutTrust && args.includes('--trust') && refusesTrust(stderr))
        return resolve(runHeadless({ ...opts, withoutTrust: true }))
      if (pending.trim()) read(pending)
      if (opts.agent === 'antigravity' && !refused && isRefusal(stderr)) handle([{ t: 'error', message: REFUSAL_HINT }])
      if (code && !text.trim() && !outcome?.failed)
        opts.onEvent?.({ t: 'error', message: hide(stderr).trim().slice(-800) || `Agent zakończył się kodem ${code}` })
      const failed = !opts.signal?.aborted && (code !== 0 || outcome?.failed)
      opts.onEvent?.({ ...summary, sessionId, ...(failed ? { failed: true } : {}) })
      if (outcome?.failed) return resolve({ text: '', sessionId, code: code || 1 })
      resolve({ text: hide(outcome?.answer ?? '') || text, sessionId, code: code ?? 0 })
    })
  })
}
