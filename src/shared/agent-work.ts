/*
 * What an agent did in a session, worked out from the lines of its own session file: the pure rules behind the Agent
 * work view (one day, one session on a timeline, two sessions side by side).
 *
 * WorkReader takes the lines of one file one by one and keeps:
 * - events: the messages of the person, the files the agent changed, and the permissions that were given or refused.
 *   Only a change that succeeded counts. Claude Code writes who answered a permission since late 2026; an older file
 *   holds only the refusals. Codex names a command that ran outside its sandbox, and a refusal. A permission that a
 *   setting gave by itself is not an event, one that a setting refused is. A tool that the agent only has to call again,
 *   because its own check did not answer, was not refused.
 * - spans: when the agent worked. A message starts a span and every later line of the turn makes it longer; a pause of
 *   more than PAUSE_MS inside a turn (a question left open, a laptop asleep) is not work.
 * - end: how the session stands: the agent answered, it failed, or the turn is still open.
 * - answer: the last thing the agent said.
 * Keys and tokens are masked and texts are cut before they leave the reader. A file of a sub agent (`side`) adds only
 * its files, permissions and work, since its messages are not the person's.
 *
 * commitsOf reads the reflog of the session's folder: it names what was committed in that folder and when, so the
 * commits of another worktree stay out. A commit belongs to a session that worked within COMMIT_NEAR_MS before it.
 * onDay cuts a session to one local day, stackFiles joins the changes of one file between two other events, and
 * compareFiles splits the files of two sessions into shared and own.
 */
import { clipUnits } from './clip'
import { transcriptLine } from './history-import'
import { hideKeys } from './secret-text'
import type { AgentId, HistorySession, TerminalStatus, UsageRow } from './types'

export const PAUSE_MS = 10 * 60_000
export const COMMIT_NEAR_MS = 2 * 60_000
export const TEXT_MAX = 400
export const ANSWER_MAX = 6000
export const EVENTS_MAX = 5000
const MASK_REACH = 20_000
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/

export type WorkKind = 'prompt' | 'file' | 'approval' | 'commit'
export const WORK_KINDS: readonly WorkKind[] = ['prompt', 'file', 'approval', 'commit']
export type FileChange = 'added' | 'modified' | 'deleted'

interface At {
  at: number
}
export interface PromptEvent extends At {
  kind: 'prompt'
  text: string
}
export interface FileEvent extends At {
  kind: 'file'
  path: string
  change: FileChange
  plus?: number
  minus?: number
  times?: number
}
export interface ApprovalEvent extends At {
  kind: 'approval'
  tool: string
  detail: string
  given: boolean
  rule?: boolean
}
export interface CommitEvent extends At {
  kind: 'commit'
  hash: string
  subject: string
}
export type WorkEvent = PromptEvent | FileEvent | ApprovalEvent | CommitEvent

export type WorkEnd = 'answered' | 'open' | 'failed'
export type WorkSpan = [from: number, to: number]

export interface WorkFacts {
  events: WorkEvent[]
  spans: WorkSpan[]
  end: WorkEnd
  answer: string
}

export interface WorkSession extends Omit<HistorySession, 'tokens'> {
  end: WorkEnd
  activeMs: number
  prompts: number
  files: string[]
  commits: number
  usage: UsageRow[]
}

export interface WorkDay {
  day: string
  sessions: WorkSession[]
  unread: number
  withheld: AgentId[]
}

export interface WorkDetail {
  session: WorkSession
  events: WorkEvent[]
  answer: string
  cut: boolean
}

type Json = Record<string, unknown>

const obj = (value: unknown): Json | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : undefined
const str = (value: unknown): string => (typeof value === 'string' ? value : '')
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const num = (value: unknown): number => (typeof value === 'number' && value > 0 ? Math.round(value) : 0)
const parsed = (text: string): Json | undefined => {
  try {
    return obj(JSON.parse(text))
  } catch {
    return undefined
  }
}

export function shortText(text: string, max = TEXT_MAX): string {
  const line = hideKeys(text.slice(0, MASK_REACH))
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim()
  return line.length > max ? `${clipUnits(line, max - 1).trimEnd()}…` : line
}

const plainAnswer = (text: string): string => {
  const safe = hideKeys(text.slice(0, MASK_REACH)).trim()
  return safe.length > ANSWER_MAX ? `${clipUnits(safe, ANSWER_MAX).trimEnd()}…` : safe
}

export function relativePath(file: string, cwd: string): string {
  const slashed = file.replace(/\\/g, '/')
  const root = cwd.replace(/\\/g, '/').replace(/\/+$/, '')
  return root && slashed.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? slashed.slice(root.length + 1) : slashed
}

const EDITS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])
const COPILOT_EDITS: Record<string, FileChange> = { create: 'added', edit: 'modified', str_replace_editor: 'modified' }
const INTERRUPTED = '[Request interrupted by user'
const REFUSED = /^(The user doesn't want to proceed with this tool use|Permission to use .+ has been denied)/
const CODEX_REFUSED = /\b(?:rejected|declined) by (?:the )?user\b/i
const CODEX_FILES = /^([AMD]) (.+)$/
const CODEX_CHANGE: Record<string, FileChange> = { A: 'added', M: 'modified', D: 'deleted' }

interface Call {
  tool: string
  detail: string
  file: string
  asked?: boolean
}

function diffLines(patch: unknown): { plus?: number; minus?: number } {
  let plus = 0
  let minus = 0
  for (const hunk of list(patch))
    for (const line of list(obj(hunk)?.lines)) {
      if (str(line).startsWith('+')) plus++
      else if (str(line).startsWith('-')) minus++
    }
  return plus || minus ? { plus, minus } : {}
}

const partText = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : list(content)
        .map((part) => str(obj(part)?.text))
        .filter(Boolean)
        .join('\n')

export class WorkReader {
  private readonly events: WorkEvent[] = []
  private readonly spans: WorkSpan[] = []
  private readonly calls = new Map<string, Call>()
  private end: WorkEnd = 'open'
  private answer = ''
  private cwd: string

  constructor(
    private readonly agent: AgentId,
    cwd: string,
    private readonly side = false
  ) {
    this.cwd = cwd
  }

  add(line: string): void {
    const o = parsed(line)
    const at = Date.parse(str(o?.timestamp))
    if (!o || Number.isNaN(at)) return
    if (this.agent === 'claude') this.claude(o, line, at)
    else if (this.agent === 'codex') this.codex(o, line, at)
    else if (this.agent === 'copilot') this.copilot(o, line, at)
  }

  facts(): WorkFacts {
    return { events: this.events, spans: this.spans, end: this.end, answer: this.answer }
  }

  private push(event: WorkEvent): void {
    if (this.events.length < EVENTS_MAX) this.events.push(event)
  }

  private work(at: number, starts = false): void {
    const span = this.spans.at(-1)
    if (starts || !span || at - span[1] > PAUSE_MS) this.spans.push([at, at])
    else if (at > span[1]) span[1] = at
  }

  private file(at: number, file: string, change: FileChange, lines: { plus?: number; minus?: number } = {}): void {
    if (file) this.push({ kind: 'file', at, path: relativePath(file, this.cwd), change, ...lines })
  }

  private permission(at: number, call: Call | undefined, given: boolean, rule = false): void {
    const tool = call?.tool ?? ''
    this.push({ kind: 'approval', at, tool, detail: call?.detail ?? '', given, ...(rule ? { rule } : {}) })
  }

  private message(line: string, at: number): void {
    const message = this.side ? undefined : transcriptLine(this.agent, line)
    if (!message) return
    if (message.role === 'agent') {
      this.answer = plainAnswer(message.text)
      this.end = 'answered'
      return
    }
    this.end = 'open'
    if (message.text.startsWith(INTERRUPTED)) return
    this.work(at, true)
    this.push({ kind: 'prompt', at, text: shortText(message.text) })
  }

  private claude(o: Json, line: string, at: number): void {
    if (o.type !== 'user' && o.type !== 'assistant') return
    if (o.isCompactSummary || o.isMeta) return
    this.cwd ||= str(o.cwd)
    const parts = list(obj(o.message)?.content).map(obj)
    const results = parts.filter((p) => p?.type === 'tool_result')
    if (this.side || o.type === 'assistant' || results.length) this.work(at)
    if (!o.isSidechain) this.message(line, at)
    for (const part of parts) if (part?.type === 'tool_use') this.claudeCall(part)
    if (o.type === 'assistant' && !o.isSidechain) {
      if (o.isApiErrorMessage) this.end = 'failed'
      else if (parts.some((p) => p?.type === 'tool_use')) this.end = 'open'
    }
    for (const part of results) if (part) this.claudeResult(o, part, at)
  }

  private claudeCall(part: Json): void {
    const input = obj(part.input) ?? {}
    const tool = str(part.name)
    const file = EDITS.has(tool) ? str(input.file_path) || str(input.notebook_path) : ''
    const said = file || str(input.file_path) || str(input.command) || str(input.url) || str(input.pattern)
    const detail = shortText(relativePath(said, this.cwd))
    this.calls.set(str(part.id), { tool, file, detail })
  }

  private claudeResult(o: Json, part: Json, at: number): void {
    const id = str(part.tool_use_id)
    const call = this.calls.get(id)
    this.calls.delete(id)
    const result = obj(o.toolUseResult)
    const decision = obj(o.permissionDecision)
    const person = str(decision?.source).startsWith('user')
    if (o.toolDenialKind === 'automode-unavailable') return
    if (decision?.decision === 'reject') this.permission(at, call, false, !person)
    else if (!decision && part.is_error && REFUSED.test(partText(part.content))) this.permission(at, call, false)
    else if (person || (call?.tool === 'ExitPlanMode' && !part.is_error)) this.permission(at, call, true)
    if (part.is_error) return
    if (call?.file)
      this.file(at, call.file, result?.type === 'create' ? 'added' : 'modified', diffLines(result?.structuredPatch))
    const shell = obj(result?.bashEditDiff)
    const created = new Set(list(shell?.createdFiles))
    for (const [i, file] of list(shell?.changedFiles).entries()) {
      const lines = obj(list(shell?.changedLines)[i])
      const change = created.has(file) ? 'added' : 'modified'
      this.file(at, str(file), change, lines ? { plus: num(lines.added), minus: num(lines.removed) } : {})
    }
  }

  private codex(o: Json, line: string, at: number): void {
    const p = obj(o.payload) ?? {}
    if (o.type === 'session_meta' || o.type === 'turn_context') this.cwd ||= str(p.cwd)
    if (o.type === 'event_msg') {
      if (p.type === 'task_complete') this.end = 'answered'
      else if (p.type === 'error') this.end = 'failed'
      else if (p.type === 'turn_aborted') this.end = 'open'
      return
    }
    if (o.type !== 'response_item') return
    if (p.type === 'message' && p.role === 'user') return this.message(line, at)
    this.work(at)
    if (p.type === 'message') return this.message(line, at)
    if (p.type === 'function_call' || p.type === 'custom_tool_call') this.codexCall(p)
    else if (p.type === 'function_call_output' || p.type === 'custom_tool_call_output') this.codexResult(p, at)
  }

  private codexCall(p: Json): void {
    const args = parsed(str(p.arguments)) ?? {}
    const command = args.command ?? args.cmd
    const said = Array.isArray(command) ? command.map(str).join(' ') : str(command)
    const patch = p.name === 'apply_patch' || said.includes('apply_patch')
    this.end = 'open'
    this.calls.set(str(p.call_id), {
      tool: str(p.name),
      file: patch ? 'patch' : '',
      detail: patch ? '' : shortText(said),
      asked: args.sandbox_permissions === 'require_escalated' || args.with_escalated_permissions === true
    })
  }

  private codexResult(p: Json, at: number): void {
    const id = str(p.call_id)
    const call = this.calls.get(id)
    this.calls.delete(id)
    const raw = typeof p.output === 'string' ? p.output : str(obj(p.output)?.content) || partText(p.output)
    const text = str(parsed(raw)?.output) || raw
    if (CODEX_REFUSED.test(text.slice(0, 300))) return this.permission(at, call, false)
    if (call?.asked) this.permission(at, call, true)
    if (!call?.file || !text.includes('Success. Updated the following files')) return
    for (const line of text.split(/\r?\n/)) {
      const m = CODEX_FILES.exec(line)
      if (m) this.file(at, m[2].trim(), CODEX_CHANGE[m[1]])
    }
  }

  private copilot(o: Json, line: string, at: number): void {
    const d = obj(o.data) ?? {}
    const type = str(o.type)
    if (type === 'session.start') this.cwd ||= str(obj(d.context)?.cwd)
    else if (type === 'user.message') this.message(line, at)
    else if (type === 'session.error') this.end = 'failed'
    else if (type === 'abort') this.end = 'open'
    else if (type.startsWith('assistant.') || type.startsWith('tool.')) {
      this.work(at)
      if (type === 'assistant.message') this.message(line, at)
      else if (type === 'tool.execution_start') {
        const args = obj(d.arguments) ?? {}
        const file = COPILOT_EDITS[str(d.toolName)] ? str(args.path) : ''
        this.end = 'open'
        const detail = shortText(relativePath(str(args.path) || str(args.command), this.cwd))
        this.calls.set(str(d.toolCallId), { tool: str(d.toolName), file, detail })
      } else if (type === 'tool.execution_complete') {
        const call = this.calls.get(str(d.toolCallId))
        this.calls.delete(str(d.toolCallId))
        if (['denied', 'rejected'].includes(str(obj(d.error)?.code))) this.permission(at, call, false)
        else if (d.success === true && call?.file) this.file(at, call.file, COPILOT_EDITS[call.tool])
      }
    }
  }
}

export function joinSpans(spans: readonly WorkSpan[]): WorkSpan[] {
  const out: WorkSpan[] = []
  for (const [from, to] of spans.toSorted((a, b) => a[0] - b[0])) {
    const last = out.at(-1)
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else out.push([from, to])
  }
  return out
}

export const joinFacts = (main: WorkFacts, sides: readonly WorkFacts[]): WorkFacts =>
  sides.length
    ? {
        ...main,
        events: [main, ...sides].flatMap((f) => f.events).toSorted((a, b) => a.at - b.at),
        spans: joinSpans([main, ...sides].flatMap((f) => f.spans))
      }
    : main

const REFLOG = /^HEAD@\{(\d+)\}$/
const COMMITTED = /^(?:commit(?: \((initial|merge|amend)\))?|cherry-pick|revert): (.*)$/

export function commitsOf(reflog: string): CommitEvent[] {
  const out: CommitEvent[] = []
  for (const line of reflog.split('\n').toReversed()) {
    const [hash = '', selector = '', action = ''] = line.split('\0')
    const at = Number(REFLOG.exec(selector)?.[1]) * 1000
    const made = COMMITTED.exec(action)
    if (!made || !hash || Number.isNaN(at)) continue
    if (made[1] === 'amend') out.pop()
    out.push({ kind: 'commit', at, hash, subject: shortText(made[2], 200) })
  }
  return out.toSorted((a, b) => a.at - b.at)
}

export const commitsNear = (commits: readonly CommitEvent[], spans: readonly WorkSpan[]): CommitEvent[] =>
  commits.filter((c) => spans.some(([from, to]) => c.at >= from - 1000 && c.at <= to + COMMIT_NEAR_MS))

export function dayRange(day: string): WorkSpan | undefined {
  const m = DAY.exec(day)
  if (!m) return undefined
  const [year, month, date] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])]
  const start = new Date(year, month, date)
  if (start.getMonth() !== month || start.getDate() !== date) return undefined
  return [start.getTime(), new Date(year, month, date + 1).getTime()]
}

export const activeMs = (spans: readonly WorkSpan[], [from, to]: WorkSpan = [0, Infinity]): number =>
  spans.reduce((sum, span) => sum + Math.max(0, Math.min(span[1], to) - Math.max(span[0], from)), 0)

export const filesOf = (events: readonly WorkEvent[]): string[] => [
  ...new Set(events.flatMap((e) => (e.kind === 'file' ? [e.path] : [])))
]

export function onDay(facts: WorkFacts, range: WorkSpan): WorkFacts | undefined {
  const inside = (at: number): boolean => at >= range[0] && at < range[1]
  const events = facts.events.filter((e) => inside(e.at))
  const spans = facts.spans.filter(([from, to]) => from < range[1] && to >= range[0])
  return events.length || spans.length ? { ...facts, events, spans } : undefined
}

export function sessionOf(
  base: HistorySession,
  facts: WorkFacts,
  usage: UsageRow[],
  range: WorkSpan = [0, Infinity]
): WorkSession {
  const { tokens: _tokens, ...rest } = base
  return {
    ...rest,
    title: shortText(base.title, 140),
    end: facts.end,
    activeMs: activeMs(facts.spans, range),
    prompts: facts.events.filter((e) => e.kind === 'prompt').length,
    files: filesOf(facts.events),
    commits: facts.events.filter((e) => e.kind === 'commit').length,
    usage
  }
}

const change = (first: FileChange, last: FileChange): FileChange =>
  last === 'deleted' ? 'deleted' : first === 'added' ? 'added' : last

export function stackFiles(events: readonly WorkEvent[]): WorkEvent[] {
  const out: WorkEvent[] = []
  let open = new Map<string, FileEvent>()
  for (const event of events) {
    const had = event.kind === 'file' ? open.get(event.path) : undefined
    if (event.kind !== 'file') {
      open = new Map()
      out.push(event)
    } else if (had) {
      had.times = (had.times ?? 1) + 1
      had.change = change(had.change, event.change)
      if (event.plus !== undefined) had.plus = (had.plus ?? 0) + event.plus
      if (event.minus !== undefined) had.minus = (had.minus ?? 0) + event.minus
    } else {
      const copy = { ...event }
      open.set(event.path, copy)
      out.push(copy)
    }
  }
  return out
}

export type WorkState = 'waiting' | 'running' | 'failed' | 'stopped' | 'finished'
export const WORK_STATES: readonly WorkState[] = ['waiting', 'running', 'failed', 'stopped', 'finished']

export function workState(end: WorkEnd, live?: TerminalStatus): WorkState {
  if (live === 'blocked' || live === 'done') return 'waiting'
  if (live === 'working' || live === 'starting') return 'running'
  return end === 'answered' ? 'finished' : end === 'failed' ? 'failed' : 'stopped'
}

const sorted = (files: ReadonlySet<string>, keep: (file: string) => boolean): string[] =>
  [...files].filter(keep).toSorted((x, y) => x.localeCompare(y))

export function compareFiles(
  a: readonly string[],
  b: readonly string[]
): { shared: string[]; onlyA: string[]; onlyB: string[] } {
  const inA = new Set(a)
  const inB = new Set(b)
  return {
    shared: sorted(inA, (file) => inB.has(file)),
    onlyA: sorted(inA, (file) => !inB.has(file)),
    onlyB: sorted(inB, (file) => !inA.has(file))
  }
}
