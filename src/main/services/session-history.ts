/*
 * The session history: one list of the past sessions of the agents whose own session files the app can read
 * (Claude Code, Codex, Copilot CLI), for every project, and the resume of one of them.
 *
 * - Read only. Nothing is ever written into an agent's folder. Only the head of each file is read (HEAD_BYTES), and
 *   from it only the id, the start time, the folder, the branch and the first user line; the list never needs the rest
 *   of the conversation. A huge file therefore costs the same as a small one.
 * - Files older than WINDOW_DAYS are not opened, and the list holds at most MAX_SESSIONS entries.
 * - The first user line is kept for display inside the app. It is never logged, never sent anywhere and never
 *   reaches a command line.
 * - Resume builds its command from fixed parts: the agent's own resume arguments and a session id that passed
 *   isSessionId. The folder is the one found in the file at listing time and must still be a directory; nothing
 *   the renderer sends but the agent and the id is used.
 * - Token numbers come from the usage reader and cover its window of 14 days only.
 * - Claude Code writes the name of a session (given by the person or generated) as a line of its own and repeats it near
 *   the end, so for its files NAME_BYTES of the tail are read for that line only.
 * - historyTranscript reads the tail of one listed session file (TAIL_BYTES, and further back up to TAIL_MAX_BYTES while it
 *   holds fewer messages than the chat shows, because tool results can fill a tail), and only while the opt-in setting
 *   historyTranscript is on and the agent's consent is given at the time of the read, so a consent withdrawn after the
 *   list was read still stops it. Its messages go to the renderer for display in a chat;
 *   they are never logged and never sent anywhere.
 * - historySearch looks for words in the messages of the listed sessions (history-search.ts), when the person searches in
 *   messages in the history window. It keeps to the agents with consent at the time of the search and leaves out the
 *   archived sessions; a new search stops the one before it, so an empty query only stops it.
 * - historyList asks once per agent before it first reads that agent's files, and skips an agent without consent.
 * Tests build their own roots on a made-up home folder and call listSessions, so they never hit that question.
 */
import fs from 'node:fs'
import path from 'node:path'
import type {
  AgentId,
  HistoryResult,
  HistorySearchResult,
  HistorySession,
  TerminalInfo,
  TerminalCreate,
  UsageCounts
} from '@shared/types'
import {
  HISTORY_AGENTS,
  cleanTitle,
  isBoilerplate,
  isHistoryAgent,
  isSessionId,
  matchesScope,
  type HistoryFilter
} from '@shared/history'
import { searchTerms } from '@shared/history-search'
import { projectOf } from '@shared/usage'
import { AGENTS, agentSpec } from './agents'
import { listProjects } from './projects'
import { createTerminal } from './pty'
import { consentState, historyRootsFor, usageRootsFor, withheldAgents } from '@shared/history-consent'
import type { HistoryConsent } from '@shared/history-consent'
import { ensureHistoryConsent, getHistoryConsent } from './history-consent'
import { TRANSCRIPT_MAX, parseTranscript, type TranscriptMessage } from '@shared/history-import'
import { searchFiles, type SearchFile } from './history-search'
import { withoutArchived } from './session-archive'
import { getSettings } from './settings'
import { claudeRoots, codexRoots, copilotRoots, usageSessionTotals } from './usage'

export const HEAD_BYTES = 256 * 1024
export const WINDOW_DAYS = 90
export const MAX_SESSIONS = 500
export const TAIL_BYTES = 512 * 1024
export const TAIL_MAX_BYTES = 8 * 1024 * 1024
const NAME_BYTES = 64 * 1024
const MAX_LINES = 600
const DAY_MS = 86_400_000

export interface HistoryRoots {
  claude: string[]
  codex: string[]
  copilot: string[]
}

export const defaultRoots = (): HistoryRoots => ({
  claude: claudeRoots(),
  codex: codexRoots().slice(0, 1),
  copilot: copilotRoots()
})

interface Found {
  agent: AgentId
  id: string
  file: string
  usageKey: string
  mtimeMs: number
  birthMs: number
}

interface Head {
  cwd: string
  branch: string
  startedAt?: number
  title: string
}

export function readHead(file: string): string[] {
  let fd: number | undefined
  try {
    fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(HEAD_BYTES)
    const n = fs.readSync(fd, buf, 0, HEAD_BYTES, 0)
    const lines = buf.toString('utf8', 0, n).split('\n')
    if (n === HEAD_BYTES) lines.pop()
    return lines.slice(0, MAX_LINES)
  } catch {
    return []
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

export function readTail(file: string, bytes = TAIL_BYTES): string[] {
  let fd: number | undefined
  try {
    fd = fs.openSync(file, 'r')
    const size = fs.fstatSync(fd).size
    const start = Math.max(0, size - bytes)
    const buf = Buffer.alloc(Math.min(bytes, size))
    const n = fs.readSync(fd, buf, 0, buf.length, start)
    const lines = buf.toString('utf8', 0, n).split('\n')
    if (start > 0) lines.shift()
    return lines
  } catch {
    return []
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const time = (v: unknown): number | undefined => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN
  return Number.isNaN(t) ? undefined : t
}
const textOf = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  for (const part of content) {
    const text = str(part?.text)
    if (text && (part?.type === 'text' || part?.type === 'input_text')) return text
  }
  return ''
}

interface CodexPayload {
  cwd?: unknown
  git?: { branch?: unknown }
  timestamp?: unknown
  type?: unknown
  message?: unknown
  role?: unknown
  content?: unknown
}

interface CopilotData {
  context?: { cwd?: unknown; branch?: unknown }
  startTime?: unknown
  content?: unknown
}

interface HistoryLine {
  cwd?: unknown
  gitBranch?: unknown
  timestamp?: unknown
  type?: unknown
  isMeta?: unknown
  isSidechain?: unknown
  message?: { content?: unknown } | null
  payload?: CodexPayload | null
  data?: CopilotData | null
}

function parseLines(lines: string[], visit: (obj: HistoryLine) => void): void {
  for (const line of lines) {
    if (!line.trim()) continue
    try {
      const obj = JSON.parse(line) as HistoryLine | null
      if (obj && typeof obj === 'object') visit(obj)
    } catch {}
  }
}

export function parseClaudeHead(lines: string[]): Head {
  const head: Head = { cwd: '', branch: '', title: '' }
  parseLines(lines, (o) => {
    head.cwd ||= str(o.cwd)
    const branch = str(o.gitBranch)
    if (!head.branch && branch && branch !== 'HEAD') head.branch = branch
    head.startedAt ??= time(o.timestamp)
    if (!head.title && o.type === 'user' && !o.isMeta && !o.isSidechain) {
      const text = textOf(o.message?.content)
      if (!isBoilerplate(text)) head.title = cleanTitle(text)
    }
  })
  return head
}

export function parseCodexHead(lines: string[]): Head {
  const head: Head = { cwd: '', branch: '', title: '' }
  parseLines(lines, (o) => {
    const p: CodexPayload = o.payload && typeof o.payload === 'object' ? o.payload : {}
    if (o.type === 'session_meta') {
      head.cwd ||= str(p.cwd)
      head.branch ||= str(p.git?.branch)
      head.startedAt ??= time(p.timestamp) ?? time(o.timestamp)
      return
    }
    if (head.title) return
    let text = ''
    if (o.type === 'event_msg' && p.type === 'user_message') text = str(p.message)
    else if (o.type === 'response_item' && p.type === 'message' && p.role === 'user') text = textOf(p.content)
    if (!isBoilerplate(text)) head.title = cleanTitle(text)
  })
  return head
}

export function parseCopilotHead(lines: string[]): Head {
  const head: Head = { cwd: '', branch: '', title: '' }
  parseLines(lines, (o) => {
    const d: CopilotData = o.data && typeof o.data === 'object' ? o.data : {}
    if (o.type === 'session.start') {
      head.cwd ||= str(d.context?.cwd)
      head.branch ||= str(d.context?.branch)
      head.startedAt ??= time(d.startTime) ?? time(o.timestamp)
    } else if (!head.title && o.type === 'user.message') {
      const text = str(d.content)
      if (!isBoilerplate(text)) head.title = cleanTitle(text)
    }
  })
  return head
}

interface NameLine {
  type?: unknown
  customTitle?: unknown
  aiTitle?: unknown
}

export function parseClaudeName(lines: string[]): string {
  let custom = ''
  let generated = ''
  for (const line of lines) {
    if (!line.includes('-title"')) continue
    try {
      const o = JSON.parse(line) as NameLine | null
      if (o?.type === 'custom-title') custom = str(o.customTitle)
      else if (o?.type === 'ai-title') generated = str(o.aiTitle)
    } catch {}
  }
  return cleanTitle(custom || generated)
}

const PARSERS: Record<string, (lines: string[]) => Head> = {
  claude: parseClaudeHead,
  codex: parseCodexHead,
  copilot: parseCopilotHead
}

const UUID_IN = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i

function entries(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

function stat(file: string): fs.Stats | undefined {
  try {
    return fs.statSync(file)
  } catch {
    return undefined
  }
}

function collect(roots: HistoryRoots, since: number): Found[] {
  const out: Found[] = []
  const add = (agent: AgentId, id: string, file: string, usageKey: string): void => {
    const st = stat(file)
    if (!st || !st.isFile() || st.mtimeMs < since) return
    out.push({
      agent,
      id,
      file,
      usageKey,
      mtimeMs: st.mtimeMs,
      birthMs: st.birthtimeMs > 0 ? st.birthtimeMs : st.mtimeMs
    })
  }
  for (const root of roots.claude)
    for (const dir of entries(root))
      if (dir.isDirectory())
        for (const f of entries(path.join(root, dir.name))) {
          const id = f.name.endsWith('.jsonl') ? f.name.slice(0, -6) : ''
          if (f.isFile() && isSessionId(id)) add('claude', id, path.join(root, dir.name, f.name), id)
        }
  for (const root of roots.codex)
    for (const y of entries(root))
      if (y.isDirectory())
        for (const m of entries(path.join(root, y.name)))
          if (m.isDirectory())
            for (const d of entries(path.join(root, y.name, m.name)))
              if (d.isDirectory())
                for (const f of entries(path.join(root, y.name, m.name, d.name))) {
                  const id = /^rollout-.*\.jsonl$/.test(f.name) ? UUID_IN.exec(f.name)?.[1] : undefined
                  if (f.isFile() && id)
                    add('codex', id, path.join(root, y.name, m.name, d.name, f.name), path.basename(f.name, '.jsonl'))
                }
  for (const root of roots.copilot)
    for (const dir of entries(root))
      if (dir.isDirectory() && isSessionId(dir.name))
        add('copilot', dir.name, path.join(root, dir.name, 'events.jsonl'), dir.name)
  return out
}

const isDir = (p: string): boolean => {
  try {
    return Boolean(p) && fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

export const canResume = (agent: AgentId): boolean => {
  try {
    return Boolean(agentSpec(agent).resumeArgs)
  } catch {
    return false
  }
}

export interface ListOptions {
  roots?: HistoryRoots
  now?: number
  projects?: Array<{ name: string; path: string }>
  tokens?: Map<string, UsageCounts>
  files?: Map<string, string>
}

export function listSessions(options: ListOptions = {}): HistoryResult {
  const roots = options.roots ?? defaultRoots()
  const now = options.now ?? Date.now()
  const projects = options.projects ?? []
  const found = collect(roots, now - WINDOW_DAYS * DAY_MS).toSorted((a, b) => b.mtimeMs - a.mtimeMs)
  const truncated = found.length > MAX_SESSIONS
  const sessions: HistorySession[] = []
  const seen = new Set<string>()
  for (const f of found.slice(0, MAX_SESSIONS)) {
    const key = `${f.agent}:${f.id}`
    if (seen.has(key)) continue
    seen.add(key)
    options.files?.set(key, f.file)
    const lines = readHead(f.file)
    const head = PARSERS[f.agent](lines)
    const name = f.agent === 'claude' ? parseClaudeName([...lines, ...readTail(f.file, NAME_BYTES)]) : ''
    const project = projectOf(head.cwd, projects)
    const session: HistorySession = {
      key,
      agent: f.agent,
      id: f.id,
      cwd: head.cwd,
      exists: isDir(head.cwd),
      project: project.path,
      projectName: project.name,
      branch: head.branch,
      startedAt: Math.min(head.startedAt ?? f.birthMs, f.mtimeMs),
      endedAt: f.mtimeMs,
      title: head.title,
      resume: canResume(f.agent)
    }
    const tokens = options.tokens?.get(`${f.agent}\u0000${f.usageKey}`)
    if (tokens) session.tokens = tokens
    if (name) session.name = name
    sessions.push(session)
  }
  const read = new Set<AgentId>(HISTORY_AGENTS)
  return { sessions, unread: AGENTS.map((a) => a.id).filter((id) => !read.has(id)), truncated }
}

let last: HistorySession[] = []
let lastFiles = new Map<string, string>()

export const historyFile = (key: string): string | undefined => lastFiles.get(key)

export async function historyEntry(agent: unknown, id: unknown): Promise<{ session: HistorySession; file: string }> {
  if (!isHistoryAgent(agent) || !isSessionId(id)) throw new Error('To nie jest sesja z listy.')
  const key = `${agent}:${id}`
  if (!lastFiles.has(key)) await historyList()
  const session = last.find((s) => s.key === key)
  const file = lastFiles.get(key)
  if (!session || !file) throw new Error('Tej sesji nie ma już na liście. Odśwież listę.')
  return { session, file }
}

export async function historyList(): Promise<HistoryResult> {
  const consent = await ensureHistoryConsent({ ask: true })
  const roots = historyRootsFor(consent, defaultRoots())
  const tokens = await usageSessionTotals(usageRootsFor(consent)).catch(() => undefined)
  const projects = listProjects().map((p) => ({ name: p.name, path: p.path }))
  const files = new Map<string, string>()
  const result = listSessions({ projects, tokens, roots, files })
  last = result.sessions
  lastFiles = files
  return { ...result, withheld: withheldAgents(consent) }
}

export function resumeRequest(sessions: readonly HistorySession[], agent: unknown, id: unknown): TerminalCreate {
  if (!isHistoryAgent(agent) || !isSessionId(id)) throw new Error('To nie jest sesja z listy.')
  const session = sessions.find((s) => s.agent === agent && s.id === id)
  if (!session) throw new Error('Tej sesji nie ma już na liście. Odśwież listę.')
  if (!canResume(agent)) throw new Error('Ten agent nie ma polecenia wznowienia. Otwórz nową sesję w tym folderze.')
  if (!session.cwd || !isDir(session.cwd)) throw new Error('Folderu tej sesji już nie ma.')
  const project = listProjects().find((p) => projectOf(session.cwd, [{ name: p.name, path: p.path }]).path === p.path)
  return { kind: agent, cwd: session.cwd, projectId: project?.id, resume: id }
}

export async function historyResume(agent: AgentId, id: string): Promise<TerminalInfo> {
  if (!last.some((s) => s.agent === agent && s.id === id)) await historyList()
  return createTerminal(resumeRequest(last, agent, id))
}

export async function historyResumeTask(agent: AgentId, id: string, taskKey: string): Promise<TerminalInfo> {
  if (!last.some((s) => s.agent === agent && s.id === id)) await historyList()
  const request = resumeRequest(last, agent, id)
  return createTerminal({ ...request, taskKey, title: `${taskKey} · ${agent}` })
}

export function searchTargets(
  sessions: readonly HistorySession[],
  files: ReadonlyMap<string, string>,
  filter: HistoryFilter,
  consent: HistoryConsent
): SearchFile[] {
  return sessions.flatMap((s) => {
    const file = files.get(s.key)
    if (!file || consentState(consent, s.agent) !== 'allowed' || !matchesScope(s, filter)) return []
    return [{ key: s.key, agent: s.agent, file }]
  })
}

let searching: AbortController | undefined

export async function historySearch(filter: HistoryFilter): Promise<HistorySearchResult> {
  searching?.abort()
  const run = new AbortController()
  searching = run
  const terms = searchTerms(filter?.query)
  if (!terms.length) return { matches: [], searched: 0, total: 0 }
  return searchFiles(searchTargets(withoutArchived(last), lastFiles, filter, getHistoryConsent()), terms, {
    signal: run.signal
  })
}

export function readMessages(agent: AgentId, file: string, bytes = TAIL_BYTES): TranscriptMessage[] {
  const messages = parseTranscript(agent, readTail(file, bytes))
  const whole = bytes >= (stat(file)?.size ?? 0)
  if (whole || bytes >= TAIL_MAX_BYTES || messages.length >= TRANSCRIPT_MAX) return messages
  return readMessages(agent, file, Math.min(bytes * 4, TAIL_MAX_BYTES))
}

export function transcriptOf(
  files: ReadonlyMap<string, string>,
  agent: unknown,
  id: unknown,
  enabled: boolean,
  consent: HistoryConsent
): TranscriptMessage[] {
  if (!enabled) throw new Error('Wczytywanie wcześniejszych wiadomości jest wyłączone w ustawieniach.')
  if (!isHistoryAgent(agent) || !isSessionId(id)) throw new Error('To nie jest sesja z listy.')
  if (consentState(consent, agent) !== 'allowed')
    throw new Error('Nie masz zgody na czytanie historii tego agenta. Zmień to w Ustawieniach → Prywatność i sieć.')
  const file = files.get(`${agent}:${id}`)
  if (!file) throw new Error('Tej sesji nie ma już na liście. Odśwież listę.')
  return readMessages(agent, file)
}

export async function historyTranscript(agent: AgentId, id: string): Promise<TranscriptMessage[]> {
  if (!lastFiles.has(`${agent}:${id}`)) await historyList()
  return transcriptOf(lastFiles, agent, id, getSettings().historyTranscript === true, getHistoryConsent())
}
