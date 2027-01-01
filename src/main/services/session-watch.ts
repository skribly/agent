/*
 * Watches what the agents do in their sessions and warns the person about two things while there is still time: two
 * sessions that change the same files at once, and an agent that keeps running a command that keeps failing.
 *
 * Where it looks: a chat and a step of a pipeline hand over the JSON stream of their own run and an ACP pane its session/update messages
 * (work-feed.ts); for Claude Code and Codex in a terminal the session file of the agent is read, only when the person
 * allowed reading the history of that agent, never on another machine. Another agent in a terminal leaves nothing to
 * read and is not watched. Only names of files and commands are kept, in memory, for the last turn of each session; the
 * rules are in @shared/session-work, parallel-conflicts and retry-loop.
 *
 * Nothing polls. The session file of a working pane is read READ_MS after the pane printed something, only while a window
 * is shown, and once more when the turn stops. Work that goes on within SAME_TURN_MS of its end is the same turn, because
 * a screen can look idle for a moment. A warning the person put away stays away for that file or command until the next
 * turn. The state goes out as session:warnings only when it changed; a failing command in a pane nobody looks at also
 * raises a quiet notification. Two terminals of one agent in one folder can be told apart only by their screens, so there
 * a failing command is reported only for the terminal that shows it: the offer to stop must not name the wrong agent.
 * The watch never stops an agent by itself: interruptPane runs when the person asks. It presses the key the agent stops
 * on, Esc for most and Ctrl+C for some, and once more when the screen asks for it ("esc again to interrupt").
 */
import { BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { AgentId, TerminalInfo } from '@shared/types'
import { isAgentPane } from '@shared/harness'
import type { HistoryAgent } from '@shared/history-consent'
import { sharedFiles, type SharedFiles } from '@shared/parallel-conflicts'
import { retryLoop, sameCommand, type WorkStep } from '@shared/retry-loop'
import type { SessionWarning, SessionWarnings, WarningKind } from '@shared/session-warnings'
import { workOfAcp, workOfLine, type WorkEvent } from '@shared/session-work'
import { emit } from '../bus'
import { cancelAcpTurn, isAcpPaneId, listAcpPanes } from './acp/panes'
import { agentSpec } from './agents'
import { getHistoryConsent } from './history-consent'
import { sessionFile } from './native-sessions'
import { noticeSession } from './notices'
import { getTerminal, listTerminals, readTerminal, terminalEvents, writeTerminal } from './pty'
import { readTail, type SessionTail } from './session-tail'
import { workFeed } from './work-feed'

const READ_MS = 4000
const LAST_READ_MS = 1500
const SAME_TURN_MS = 10_000
const KEEP_MS = 12 * 3_600_000
const MAX_STEPS = 80
const MAX_CALLS = 200
const MAX_FILES = 2000
const SCREEN_LINES = 200
const ESC = '\x1b'
const LAST_LINES = 12
const AGAIN_MS = 300
const ASKS_AGAIN = /\bagain to (?:interrupt|cancel|stop)\b/i

interface Watched {
  cwd: string
  title?: string
  pane: boolean
  start: number
  end?: number
  runs: number
  files: Set<string>
  steps: WorkStep[]
  calls: Map<string, WorkEvent>
  muted: Set<string>
  session?: string
  tail?: SessionTail
  timer?: NodeJS.Timeout
  reading?: Promise<void>
}

const sessions = new Map<string, Watched>()
let shown = '{}'

const READABLE: Partial<Record<AgentId, HistoryAgent>> = { claude: 'claude', codex: 'codex' }

const windowShown = (): boolean => BrowserWindow.getAllWindows().some((w) => w.isVisible() && !w.isMinimized())

function begin(id: string, cwd: string, pane: boolean): Watched {
  const now = Date.now()
  const had = sessions.get(id)
  if (had && had.cwd === cwd && (had.end === undefined || now - had.end < SAME_TURN_MS)) {
    had.end = undefined
    publish()
    return had
  }
  clearTimeout(had?.timer)
  const turn: Watched = {
    cwd,
    pane,
    start: now,
    runs: had?.runs ?? 0,
    files: new Set(),
    steps: [],
    calls: new Map(),
    muted: new Set(),
    session: had?.session,
    tail: had?.tail
  }
  sessions.set(id, turn)
  publish()
  return turn
}

function finish(turn: Watched): void {
  turn.end ??= Date.now()
}

const real = (file: string): string => {
  try {
    return path.join(fs.realpathSync(path.dirname(file)), path.basename(file))
  } catch {
    return file
  }
}

function step(turn: Watched, event: WorkEvent): void {
  if (event.t !== 'result') {
    if (turn.calls.size >= MAX_CALLS) turn.calls.clear()
    turn.calls.set(event.id, event)
    return
  }
  const call = turn.calls.get(event.id)
  turn.calls.delete(event.id)
  if (!call || call.t === 'result' || event.outcome === 'refused') return
  if (call.t === 'command') turn.steps.push({ t: 'run', command: call.command, failed: event.outcome === 'failed' })
  else if (event.outcome === 'ok') {
    turn.steps.push({ t: 'edit' })
    for (const file of call.files) if (turn.files.size < MAX_FILES) turn.files.add(real(path.resolve(turn.cwd, file)))
  }
  if (turn.steps.length > MAX_STEPS) turn.steps.splice(0, turn.steps.length - MAX_STEPS)
}

function take(turn: Watched, events: WorkEvent[]): void {
  if (!events.length) return
  for (const event of events) if (event.at === undefined || event.at >= turn.start - 1000) step(turn, event)
  publish()
}

const shownPath = (turn: Watched, file: string): string => {
  const relative = path.relative(real(turn.cwd), file)
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : file
}

const conflicts = (): Map<string, SharedFiles> =>
  sharedFiles(
    [...sessions].map(([id, turn]) => ({
      id,
      start: turn.start,
      end: turn.end,
      files: [...turn.files].filter((file) => !turn.muted.has(file))
    }))
  )

const squeezed = (text: string): string => text.replaceAll(/[\s│]+/g, '')

function onItsScreen(id: string, command: string): boolean {
  const info = getTerminal(id)
  const twin = (other: TerminalInfo): boolean =>
    other.id !== id && !other.hidden && other.agent === info?.agent && other.cwd === info?.cwd
  if (!info || !listTerminals().some(twin)) return true
  return squeezed(readTerminal(id, SCREEN_LINES)).includes(squeezed(command.split('\n')[0]).slice(0, 24))
}

export function sessionWarnings(): SessionWarnings {
  const out: SessionWarnings = {}
  const add = (id: string, part: SessionWarning): void => void (out[id] = { ...out[id], ...part })
  for (const [id, { files, sessions: others }] of conflicts()) {
    const turn = sessions.get(id)
    if (turn) add(id, { conflict: { files: files.map((file) => shownPath(turn, file)), sessions: others } })
  }
  for (const [id, turn] of sessions) {
    const retry = turn.end === undefined ? retryLoop(turn.steps) : undefined
    if (retry && !turn.muted.has(sameCommand(retry.command)) && onItsScreen(id, retry.command)) add(id, { retry })
    if (out[id] && turn.title) add(id, { title: turn.title })
  }
  return out
}

function notice(id: string): void {
  const info = getTerminal(id) ?? listAcpPanes().find((pane) => pane.id === id)
  if (!info) return
  noticeSession(
    { id, title: info.title, status: 'retry', waits: () => Boolean(sessionWarnings()[id]?.retry) },
    { agent: info.agent ?? info.kind, projectId: info.projectId }
  )
}

function publish(): void {
  const panes = new Set([...listTerminals(), ...listAcpPanes()].map((info) => info.id))
  const old = Date.now() - KEEP_MS
  for (const [id, turn] of sessions)
    if (turn.pane ? !panes.has(id) : turn.end !== undefined && turn.end < old) sessions.delete(id)
  const now = sessionWarnings()
  const key = JSON.stringify(now)
  if (key === shown) return
  const before = JSON.parse(shown) as SessionWarnings
  shown = key
  emit('session:warnings', now)
  for (const [id, warning] of Object.entries(now)) if (warning.retry && !before[id]?.retry) notice(id)
}

function tailOf(turn: Watched, info: TerminalInfo): SessionTail | undefined {
  const agent = info.agent && READABLE[info.agent]
  if (!agent || !info.agent || !info.agentSession || info.machine || getHistoryConsent()[agent] !== true)
    return undefined
  if (turn.tail && turn.session === info.agentSession) return turn.tail
  const file = sessionFile(info.agent, info.cwd, info.agentSession)
  turn.session = info.agentSession
  turn.tail = file ? { file, offset: 0 } : undefined
  return turn.tail
}

function read(id: string): Promise<void> {
  const turn = sessions.get(id)
  const info = getTerminal(id)
  if (!turn || !info) return Promise.resolve()
  clearTimeout(turn.timer)
  turn.timer = undefined
  turn.reading = (turn.reading ?? Promise.resolve())
    .then(async () => {
      const tail = tailOf(turn, info)
      if (tail) take(turn, (await readTail(tail)).flatMap(workOfLine))
      return undefined
    })
    .catch(() => undefined)
  return turn.reading
}

function readLater(id: string, turn: Watched, ms: number): void {
  if (turn.timer) return
  turn.timer = setTimeout(() => {
    turn.timer = undefined
    if (sessions.get(id) === turn && (turn.end !== undefined || windowShown())) void read(id)
  }, ms)
  turn.timer.unref()
}

export function onPaneStatus(info: TerminalInfo): void {
  if (info.hidden || !(info.agent ?? info.acp)) return
  if (info.status === 'working') {
    begin(info.id, info.cwd, true)
    return
  }
  const turn = sessions.get(info.id)
  if (!turn || turn.end !== undefined) return
  if (info.status !== 'blocked') finish(turn)
  publish()
  if (info.acp) return
  void read(info.id).then(() => {
    if (turn.end !== undefined) readLater(info.id, turn, LAST_READ_MS)
    return undefined
  })
}

export function onPaneData(id: string): void {
  const turn = sessions.get(id)
  if (turn && turn.end === undefined && !turn.timer) readLater(id, turn, READ_MS)
}

const onStart = (id: string, cwd: string, title?: string): void => {
  const turn = begin(id, cwd, false)
  turn.runs += 1
  turn.title = title
}

const onEnd = (id: string): void => {
  const turn = sessions.get(id)
  if (!turn) return
  turn.runs = Math.max(0, turn.runs - 1)
  if (turn.runs === 0) finish(turn)
  publish()
}

const withTurn =
  <T>(work: (value: T) => WorkEvent[]) =>
  (id: string, value: T): void => {
    const turn = sessions.get(id)
    if (turn) take(turn, work(value))
  }

const onLine = withTurn(workOfLine)
const onAcp = withTurn(workOfAcp)

export function dismissWarning(id: string, kind: WarningKind): void {
  const turn = sessions.get(id)
  if (!turn) return
  if (kind === 'retry') {
    const retry = retryLoop(turn.steps)
    if (retry) turn.muted.add(sameCommand(retry.command))
  } else {
    const shared = conflicts().get(id)
    const both = [turn, ...(shared?.sessions ?? []).flatMap((other) => sessions.get(other) ?? [])]
    for (const file of shared?.files ?? []) for (const one of both) one.muted.add(file)
  }
  publish()
}

export function forgetSession(id: string): void {
  clearTimeout(sessions.get(id)?.timer)
  if (sessions.delete(id)) publish()
}

export function interruptPane(id: string): boolean {
  if (isAcpPaneId(id)) return cancelAcpTurn(id)
  const info = getTerminal(id)
  if (!info || !isAgentPane(info) || (info.status !== 'working' && info.status !== 'blocked')) return false
  const key = (info.agent && agentSpec(info.agent).stopKey) ?? ESC
  writeTerminal(id, key)
  setTimeout(() => {
    if (getTerminal(id) && ASKS_AGAIN.test(readTerminal(id, LAST_LINES))) writeTerminal(id, key)
  }, AGAIN_MS).unref()
  return true
}

export function watchSessions(): () => void {
  terminalEvents.on('status', onPaneStatus)
  terminalEvents.on('data', onPaneData)
  workFeed.on('start', onStart)
  workFeed.on('line', onLine)
  workFeed.on('acp', onAcp)
  workFeed.on('end', onEnd)
  return () => {
    terminalEvents.off('status', onPaneStatus)
    terminalEvents.off('data', onPaneData)
    workFeed.off('start', onStart)
    workFeed.off('line', onLine)
    workFeed.off('acp', onAcp)
    workFeed.off('end', onEnd)
    for (const turn of sessions.values()) clearTimeout(turn.timer)
    sessions.clear()
    shown = '{}'
  }
}
