/*
 * Runs the local authenticated HTTP control server for external Skribly commands.
 * It validates requests and exposes notifications, agent actions, and application control operations.
 * The local control API (like the herdr socket): JSON-RPC over HTTP on 127.0.0.1 with a token in a header. Port and token go
 * to ~/.skribly/control.json (owner only), which the `skribly` command reads; the former file location is kept up to date
 * while its folder exists, for scripts from before the rename. Panels created through the API send ordinary events, so the
 * interface shows them at once. Requests are guarded against web pages (DNS rebinding): only our host, no Origin header.
 * Wait calls re-check on panel events and every 500 ms; the combined state ranks what needs the person first.
 * machine.load reads the processor load, free memory and free disk space on request (it never polls), for agents that
 * want to know whether a full build fits now.
 * `mcp.write` is the only way `skribly mcp --allow-writes` changes something: it maps the tool name to its method by a
 * fixed table, shows the person the tool and its arguments in a dialog on the app window they use (one dialog at a time,
 * never without a parent, because on macOS a parentless box blocks the main process) and runs exactly those arguments
 * only after Allow. The dialog never takes the focus: while the app is in the background a notification says that a
 * change waits, and the dialog opens when a window of the app next gains the focus (a click on the notification shows
 * the main window). Deny, a closed dialog or a caller that hung up while it was open changes nothing. `events.snapshot`
 * is the read-only list `skribly mcp` diffs for milestone notifications (a turn ended, an agent waits, a pull request
 * changed). What runs is what was
 * shown: prepareWrite makes one frozen copy of the arguments and the dialog text from that copy, and the method gets
 * that copy. Arguments whose text is longer than 4,000 characters are refused before asking, and every control, format,
 * bidi, zero-width, separator, private-use or unassigned character is shown as a \u{…} escape, as are the letters that
 * draw nothing (Hangul fillers, the blank Braille pattern); a run of three or more spaces is shown as \u{0020}×N, so
 * no part of an argument can be pushed out of sight. `visual.check` runs the visual regression check of a project
 * on its saved pages and widths (from the Audits view, else its dev address), for a deploy hook. `task.cost` and
 * `cost.summary` price one task session by session and today and this month (mcp-cost.ts), read-only.
 * A development build started through the fork path (fork-build.ts) never starts the API, so the file and the
 * `skribly` command stay the installed app's.
 */
import { app, BrowserWindow, dialog, Notification, type MessageBoxOptions } from 'electron'
import { isForkBuild } from '../fork-build'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { ControlInfo, Project, SessionKind, TerminalInfo, TerminalStatus } from '@shared/types'
import { appFocusSource, whenFocused } from '../focus-wait'
import { LEGACY_DOT_DIR, LEGACY_HEADER_CWD, LEGACY_HEADER_TERMINAL } from '../legacy'
import { AGENTS } from './agents'
import { cliInstalled, cliScript, refreshUserShim, userShimPath } from './cli-shim'
import { ghPrState } from './github'
import { listProjects } from './projects'
import { visualCheck } from './audits/visual'
import { summarizeVisual } from '@shared/visual-pages'
import { ownMethod } from '@shared/own-method'
import { activeProjects } from '@shared/project-archive'
import { readMachineLoad } from './resources'
import {
  createTerminal,
  explainTerminal,
  getTerminal,
  killTerminal,
  listTerminals,
  outputMark,
  outputSince,
  readTerminal,
  sendText,
  setTerminalName,
  terminalEvents,
  writeTerminal
} from './pty'
import {
  commitRulesView,
  projectProfile,
  projectSessions,
  stagedDiffView,
  taskDetail,
  taskSummaries
} from './project-read'
import { getSettings } from './settings'
import { mt } from './ui-language'
import { localTasks } from './tasks'
import { worktreeCreate, worktreeList, worktreeRemove } from './worktrees'

export const controlFile = (): string => path.join(os.homedir(), '.skribly', 'control.json')
const legacyControlFile = (): string => path.join(os.homedir(), LEGACY_DOT_DIR, 'control.json')

let server: http.Server | undefined
let port: number | undefined
let token = ''

class RpcError extends Error {
  constructor(
    message: string,
    readonly code = -32000
  ) {
    super(message)
  }
}

const TIMEOUT_CODE = -32001
const DENIED_CODE = -32003

export const MCP_WRITE_TOOLS: Readonly<Record<string, string>> = {
  skribly_start_agent: 'agent.start',
  skribly_prompt_agent: 'agent.prompt',
  skribly_stop_agent: 'agent.stop',
  skribly_create_pane: 'pane.create',
  skribly_run_in_pane: 'pane.run',
  skribly_create_worktree: 'worktree.create',
  skribly_remove_worktree: 'worktree.remove',
  skribly_notify: 'notify'
}

const SHOWN_ARGUMENTS = 4000

const HIDDEN = /(?![\n ])[\p{Cc}\p{Cf}\p{Z}\p{Co}\p{Cn}\p{Cs}\u115F\u1160\u3164\uFFA0\u2800]/gu
const SPACE_RUN = /(?<=[^\n ]) {3,}/g
const JSON_ESCAPE = /\\(u[0-9a-fA-F]{4}|[bfnrt"\\/])/g
const SHORT_ESCAPES: Readonly<Record<string, number>> = { b: 8, t: 9, n: 10, f: 12, r: 13 }

const escaped = (code: number): string => `\\u{${code.toString(16).toUpperCase().padStart(4, '0')}}`

export function shownArguments(args: Readonly<Record<string, unknown>>): string {
  return (JSON.stringify(args, null, 2) ?? '{}')
    .replace(JSON_ESCAPE, (all, body: string) => {
      if (body in SHORT_ESCAPES) return escaped(SHORT_ESCAPES[body])
      return body.startsWith('u') ? escaped(Number.parseInt(body.slice(1), 16)) : all
    })
    .replace(HIDDEN, (c) => escaped(c.codePointAt(0) ?? 0))
    .replace(SPACE_RUN, (run) => `${escaped(32)}×${run.length}`)
}

function frozen<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const inner of Object.values(value)) frozen(inner)
    Object.freeze(value)
  }
  return value
}

export interface PreparedWrite {
  readonly tool: string
  readonly shown: string
  readonly args: Readonly<Record<string, unknown>>
}

export function prepareWrite(tool: string, args: Record<string, unknown>): PreparedWrite | undefined {
  const copy = frozen(JSON.parse(JSON.stringify(args) ?? '{}') as Record<string, unknown>)
  const shown = shownArguments(copy)
  return shown.length > SHOWN_ARGUMENTS ? undefined : Object.freeze({ tool, shown, args: copy })
}

export function describeWrite(write: PreparedWrite): string {
  return `${mt('Narzędzie')}: ${write.tool}\n${mt('Argumenty')}:\n${write.shown}`
}

let asking: Promise<unknown> = Promise.resolve()
let confirmWindow: () => BrowserWindow | undefined = () => BrowserWindow.getAllWindows()[0]

export function setConfirmWindow(provider: () => BrowserWindow | undefined): void {
  confirmWindow = provider
}

function openConfirmWindow(): void {
  try {
    const win = confirmWindow()
    if (!win || win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  } catch {
    return
  }
}

function announceWrite(write: PreparedWrite): void {
  if (process.platform === 'darwin') app.dock?.bounce('informational')
  if (!Notification.isSupported()) return
  const n = new Notification({
    title: mt('Agent czeka na Twoją zgodę'),
    body: mt('Zmiana przez MCP: {0}. Wróć do Skribly Agent, żeby odpowiedzieć.', write.tool)
  })
  n.on('click', openConfirmWindow)
  n.show()
}

function askPerson(write: PreparedWrite, signal: AbortSignal): Promise<boolean> {
  const ask = async (): Promise<boolean> => {
    if (signal.aborted) return false
    const focus = appFocusSource(app, BrowserWindow)
    if (!focus.focused()) announceWrite(write)
    const parent = await whenFocused(focus, signal)
    if (!parent || parent.isDestroyed() || signal.aborted) return false
    const options: MessageBoxOptions = {
      type: 'question',
      title: 'Skribly Agent',
      message: mt('Agent prosi przez MCP o zmianę: {0}', write.tool),
      detail: `${describeWrite(write)}\n\n${mt('Zezwól tylko wtedy, gdy ta zmiana wynika z Twojej prośby do agenta.')}`,
      buttons: [mt('Odmów'), mt('Zezwól')],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      signal
    }
    const { response } = await dialog.showMessageBox(parent, options)
    return response === 1 && !signal.aborted
  }
  const answer = asking.then(ask, ask)
  asking = answer.catch(() => undefined)
  return answer
}

interface Ctx {
  caller?: string
  cwd?: string
  signal: AbortSignal
}

export function resolveTarget(
  target: unknown,
  ctx: Pick<Ctx, 'caller'>,
  list: TerminalInfo[] = listTerminals()
): TerminalInfo {
  const t = String(target ?? '').trim()
  if (!t) throw new RpcError('Podaj cel: id panelu, nazwę agenta albo „current”.')
  if (t === 'current') {
    const found = ctx.caller ? list.find((x) => x.id === ctx.caller) : undefined
    if (!found) throw new RpcError('„current” działa tylko w panelu Skribly (brak zmiennej SKRIBLY_TERMINAL).')
    return found
  }
  const exact = list.find((x) => x.id === t) || list.find((x) => x.name === t)
  if (exact) return exact
  const prefix = t.length >= 4 ? list.filter((x) => x.id.startsWith(t)) : []
  if (prefix.length === 1) return prefix[0]
  if (prefix.length > 1) throw new RpcError(`„${t}” pasuje do kilku paneli — podaj dłuższe id.`)
  throw new RpcError(`Nie ma panelu „${t}”.`)
}

const inside = (dir: string, root: string): boolean => dir === root || dir.startsWith(root + path.sep)

export function projectFor(cwd: string, projects: Project[] = listProjects()): Project | undefined {
  return projects.filter((p) => inside(cwd, p.path)).toSorted((a, b) => b.path.length - a.path.length)[0]
}

function resolveProject(value: unknown): Project {
  const v = String(value ?? '').trim()
  const projects = listProjects()
  const found =
    projects.find((p) => p.id === v) ||
    projects.find((p) => p.name.toLowerCase() === v.toLowerCase()) ||
    projects.find((p) => path.resolve(p.path) === path.resolve(v))
  if (!found)
    throw new RpcError(
      `Nie ma projektu „${v}”. Dostępne: ${
        activeProjects(projects)
          .map((p) => p.name)
          .join(', ') || '(brak)'
      }.`
    )
  return found
}

function placement(p: Record<string, unknown>, ctx: Ctx): { cwd: string; projectId?: string } {
  if (p.project) {
    const project = resolveProject(p.project)
    return { cwd: project.path, projectId: project.id }
  }
  const caller = ctx.caller ? getTerminal(ctx.caller) : undefined
  const cwd = typeof p.cwd === 'string' && p.cwd ? path.resolve(p.cwd) : caller?.cwd || ctx.cwd
  if (!cwd) throw new RpcError('Podaj project albo cwd.')
  return { cwd, projectId: projectFor(cwd)?.id ?? caller?.projectId }
}

function projectOf(p: Record<string, unknown>, ctx: Ctx): Project {
  if (p.project) return resolveProject(p.project)
  const { projectId } = placement(p, ctx)
  const found = listProjects().find((x) => x.id === projectId)
  if (!found) throw new RpcError('Podaj project — bieżący katalog nie należy do żadnego projektu w Skribly.')
  return found
}

function readProject(p: Record<string, unknown>, ctx: Ctx): Project {
  const v = String(p.project ?? '').trim()
  if (v && path.isAbsolute(v)) {
    const found = projectFor(path.resolve(v))
    if (!found) throw new RpcError(`The path "${v}" is outside every project in Skribly, refused.`)
    return found
  }
  return projectOf(v ? { project: v } : {}, ctx)
}

const KINDS = new Set<string>(['shell', ...AGENTS.map((a) => a.id)])

function kindOf(value: unknown, fallback: SessionKind): SessionKind {
  const k = String(value ?? fallback)
  if (KINDS.has(k)) return k as SessionKind
  if (k.startsWith('custom:') && getSettings().customAgents.some((a) => `custom:${a.id}` === k)) return k as SessionKind
  const custom = getSettings().customAgents.find((a) => a.id === k || a.name.toLowerCase() === k.toLowerCase())
  if (custom) return `custom:${custom.id}`
  throw new RpcError(
    `Nieznany rodzaj „${k}”. Dostępne: ${[...KINDS].join(', ')}${getSettings().customAgents.length ? ', custom:<id>' : ''}.`
  )
}

const isAgentPane = (t: Pick<TerminalInfo, 'agent' | 'kind'>): boolean => Boolean(t.agent) || t.kind !== 'shell'

const timeoutMs = (value: unknown, fallback: number): number => {
  const sec = Number(value ?? fallback)
  return Math.max(0.1, Math.min(Number.isFinite(sec) ? sec : fallback, 6 * 3600)) * 1000
}

function waitFor<T>(id: string, ms: number, signal: AbortSignal, check: () => T | undefined): Promise<T> {
  return new Promise((resolve, reject) => {
    let done = false
    const finish = (fn: () => void) => {
      if (done) return
      done = true
      clearTimeout(timer)
      clearInterval(poll)
      terminalEvents.off('status', onEvent)
      terminalEvents.off('data', onEvent)
      signal.removeEventListener('abort', onAbort)
      fn()
    }
    const test = () => {
      try {
        const value = check()
        if (value !== undefined) finish(() => resolve(value))
      } catch (error) {
        finish(() => reject(error))
      }
    }
    const onEvent = (payload: TerminalInfo | string) => {
      if ((typeof payload === 'string' ? payload : payload.id) === id) test()
    }
    const onAbort = () => finish(() => reject(new RpcError('Przerwano.')))
    const timer = setTimeout(
      () => finish(() => reject(new RpcError('Przekroczono czas oczekiwania.', TIMEOUT_CODE))),
      ms
    )
    const poll = setInterval(test, 500)
    terminalEvents.on('status', onEvent)
    terminalEvents.on('data', onEvent)
    signal.addEventListener('abort', onAbort)
    test()
  })
}

const STATES: TerminalStatus[] = ['starting', 'working', 'blocked', 'done', 'idle', 'exited']

function parseUntil(value: unknown): TerminalStatus[] {
  const raw = String(value ?? 'done,idle,blocked,exited')
  const list = raw.split(/[,|]/).flatMap((x) => {
    const s = x.trim()
    if (s === 'finished') return ['done', 'idle', 'blocked', 'exited'] as TerminalStatus[]
    if (STATES.includes(s as TerminalStatus)) return [s as TerminalStatus]
    throw new RpcError(`Nieznany stan „${s}”. Dostępne: ${STATES.join(', ')}, finished.`)
  })
  return list
}

const ROLLUP: TerminalStatus[] = ['blocked', 'done', 'working', 'starting', 'idle', 'exited']
export function rollup(states: TerminalStatus[]): TerminalStatus | undefined {
  return ROLLUP.find((s) => states.includes(s))
}

const PR_CACHE_MS = 30_000
let prCache: { at: number; items: Awaited<ReturnType<typeof ghPrState>>[] } | undefined

async function pullRequestsOf(projectId?: string): Promise<NonNullable<Awaited<ReturnType<typeof ghPrState>>>[]> {
  const cached = prCache && Date.now() - prCache.at < PR_CACHE_MS ? prCache.items : undefined
  const items = cached
    ? cached
    : await Promise.all(listProjects().map((project) => ghPrState(project.id).catch(() => null)))
  if (!cached) prCache = { at: Date.now(), items }
  const found = items.filter((item): item is NonNullable<typeof item> => Boolean(item))
  return projectId ? found.filter((item) => item.projectId === projectId) : found
}

const pane = (t: TerminalInfo) => ({
  id: t.id,
  name: t.name,
  kind: t.kind,
  agent: t.agent,
  status: t.status,
  seen: t.seen,
  title: t.title,
  cwd: t.cwd,
  projectId: t.projectId,
  project: t.projectId ? listProjects().find((p) => p.id === t.projectId)?.name : undefined,
  worktree: t.worktree,
  machine: t.machine,
  taskKey: t.taskKey,
  agentSession: t.agentSession,
  startedAt: t.startedAt,
  exitCode: t.exitCode
})

type Params = Record<string, unknown>
type Method = (p: Params, ctx: Ctx) => unknown | Promise<unknown>

async function startPane(p: Params, ctx: Ctx, kind: SessionKind): Promise<TerminalInfo> {
  let { cwd, projectId } = placement(p, ctx)
  let worktree: string | undefined
  if (p.worktree) {
    const project = projectOf(p, ctx)
    const wt = await worktreeCreate({
      projectId: project.id,
      branch: String(p.worktree),
      base: p.base ? String(p.base) : undefined
    })
    cwd = wt.path
    projectId = project.id
    worktree = wt.branch
  }
  return createTerminal({
    kind,
    cwd,
    projectId,
    name: p.name ? String(p.name) : undefined,
    title: p.title ? String(p.title) : undefined,
    prompt: p.prompt ? String(p.prompt) : undefined,
    machine: p.machine ? String(p.machine) : undefined,
    worktree
  })
}

async function promptAgent(p: Params, ctx: Ctx) {
  const t = resolveTarget(p.target, ctx)
  const text = String(p.text ?? '')
  if (!text) throw new RpcError('Podaj tekst wiadomości.')
  const startedAt = Date.now()
  const mark = outputMark(t.id)
  sendText(t.id, text)
  if (!p.wait) return { sent: true, id: t.id }
  const ms = timeoutMs(p.timeout, 600)
  let sawWork = false
  const status = await waitFor(t.id, ms, ctx.signal, () => {
    const now = getTerminal(t.id)
    if (!now) throw new RpcError('Panel został zamknięty.')
    if (now.status === 'working' || now.status === 'starting') {
      sawWork = true
      return undefined
    }
    if (now.status === 'blocked' || now.status === 'exited') return now.status
    if (sawWork || (Date.now() - startedAt > 4000 && outputMark(t.id) > mark + text.length + 16)) return now.status
    if (Date.now() - startedAt > 20_000) return now.status
    return undefined
  })
  return { id: t.id, status, output: readTerminal(t.id, Number(p.lines) || 80) }
}

const METHODS: Record<string, Method> = {
  'machine.load': () => readMachineLoad(),

  status: () => {
    const list = listTerminals()
    const counts: Partial<Record<TerminalStatus, number>> = {}
    for (const t of list.filter(isAgentPane)) counts[t.status] = (counts[t.status] || 0) + 1
    return {
      app: 'skribly',
      version: app.getVersion(),
      pid: process.pid,
      panes: list.length,
      agents: list.filter(isAgentPane).length,
      states: counts,
      rollup: rollup(list.filter(isAgentPane).map((t) => t.status))
    }
  },

  'workspace.list': async () => {
    const list = listTerminals()
    const inUse = (p: Project) => list.some((t) => t.projectId === p.id || inside(t.cwd, p.path))
    const shown = listProjects().filter((p) => !p.archived || inUse(p))
    return Promise.all(
      shown.map(async (project) => {
        const trees = await worktreeList(project.id).catch(() => [])
        const roots = trees.length ? trees : [{ path: project.path, branch: '', head: '', main: true }]
        const used = new Set<string>()
        const worktrees = roots
          .toSorted((a, b) => b.path.length - a.path.length)
          .map((w) => {
            const panes = list.filter((t) => !used.has(t.id) && inside(t.cwd, w.path))
            panes.forEach((t) => used.add(t.id))
            return {
              path: w.path,
              branch: w.branch,
              main: w.main,
              state: rollup(panes.filter(isAgentPane).map((t) => t.status)),
              panes: panes.map(pane)
            }
          })
          .toSorted((a, b) => Number(b.main) - Number(a.main))
        const states = worktrees.flatMap((w) => w.panes.filter(isAgentPane).map((x) => x.status))
        return { id: project.id, name: project.name, path: project.path, state: rollup(states), worktrees }
      })
    )
  },

  'pane.list': () => listTerminals().map(pane),
  'pane.create': async (p, ctx) => pane(await startPane(p, ctx, kindOf(p.kind, 'shell'))),
  'pane.run': (p, ctx) => {
    const t = resolveTarget(p.target, ctx)
    const command = String(p.command ?? '')
    if (!command) throw new RpcError('Podaj polecenie.')
    writeTerminal(t.id, command + '\r')
    return { id: t.id, sent: true }
  },
  'pane.write': (p, ctx) => {
    const t = resolveTarget(p.target, ctx)
    writeTerminal(t.id, String(p.data ?? ''))
    return { id: t.id, sent: true }
  },
  'pane.read': (p, ctx) => {
    const t = resolveTarget(p.target, ctx)
    return { id: t.id, status: getTerminal(t.id)?.status, text: readTerminal(t.id, Number(p.lines) || 60) }
  },
  'pane.wait-output': async (p, ctx) => {
    const t = resolveTarget(p.target, ctx)
    let re: RegExp
    try {
      re = new RegExp(String(p.regex ?? ''), p.flags ? String(p.flags) : 'm')
    } catch (error) {
      throw new RpcError(`Nieprawidłowe wyrażenie: ${(error as Error).message}`)
    }
    const mark = outputMark(t.id)
    const onlyNew = Boolean(p.new)
    const lines = Number(p.lines) || 200
    const match = await waitFor(t.id, timeoutMs(p.timeout, 60), ctx.signal, () => {
      if (!getTerminal(t.id)) throw new RpcError('Panel został zamknięty.')
      const text = onlyNew ? outputSince(t.id, mark) : readTerminal(t.id, lines)
      const m = re.exec(text)
      return m ? { match: m[0], groups: m.slice(1) } : undefined
    })
    return { id: t.id, matched: true, ...match }
  },
  'pane.rename': (p, ctx) =>
    pane(setTerminalName(resolveTarget(p.target, ctx).id, p.name ? String(p.name) : undefined)),
  'pane.close': (p, ctx) => {
    const t = resolveTarget(p.target, ctx)
    killTerminal(t.id)
    return { id: t.id, closed: true }
  },

  'agent.list': () => listTerminals().filter(isAgentPane).map(pane),
  'agent.start': async (p, ctx) => {
    if (!p.kind && !p.agent) throw new RpcError(`Podaj kind (agent): ${AGENTS.map((a) => a.id).join(', ')}.`)
    const kind = kindOf(p.kind ?? p.agent, 'claude')
    if (kind === 'shell') throw new RpcError('agent.start uruchamia agenta — dla powłoki użyj pane.create.')
    return pane(await startPane(p, ctx, kind))
  },
  'agent.prompt': (p, ctx) => promptAgent(p, ctx),
  'agent.read': (p, ctx) => METHODS['pane.read'](p, ctx),
  'agent.wait': async (p, ctx) => {
    const t = resolveTarget(p.target, ctx)
    const until = parseUntil(p.until)
    const status = await waitFor(t.id, timeoutMs(p.timeout, 600), ctx.signal, () => {
      const now = getTerminal(t.id)
      if (!now) {
        if (until.includes('exited')) return 'exited' as TerminalStatus
        throw new RpcError('Panel został zamknięty.')
      }
      return until.includes(now.status) ? now.status : undefined
    })
    return { id: t.id, status }
  },
  'agent.explain': (p, ctx) => explainTerminal(resolveTarget(p.target, ctx).id),
  'agent.stop': (p, ctx) => METHODS['pane.close'](p, ctx),

  'worktree.list': async (p, ctx) => worktreeList(projectOf(p, ctx).id),
  'worktree.create': async (p, ctx) => {
    if (!p.branch) throw new RpcError('Podaj branch.')
    return worktreeCreate({
      projectId: projectOf(p, ctx).id,
      branch: String(p.branch),
      base: p.base ? String(p.base) : undefined
    })
  },
  'worktree.remove': async (p, ctx) => {
    const project = projectOf(p, ctx)
    const key = String(p.path ?? p.branch ?? '')
    const wt = (await worktreeList(project.id)).find(
      (w) => !w.main && (path.resolve(w.path) === path.resolve(key) || w.branch === key)
    )
    if (!wt) throw new RpcError(`Nie ma worktree „${key}” (główna kopia nie jest usuwana).`)
    await worktreeRemove({ projectId: project.id, path: wt.path, force: Boolean(p.force) })
    return { removed: wt.path, branch: wt.branch }
  },

  'project.profile': async (p, ctx) => projectProfile(readProject(p, ctx)),
  'task.list': (p, ctx) => taskSummaries(readProject(p, ctx), localTasks()),
  'task.get': (p, ctx) => taskDetail(readProject(p, ctx), p.key, localTasks()),
  'session.list': (p, ctx) => {
    const project = readProject(p, ctx)
    return projectSessions(project, listTerminals(), (id) =>
      id ? listProjects().find((x) => x.id === id)?.name : undefined
    )
  },
  'git.staged-diff': async (p, ctx) => stagedDiffView(readProject(p, ctx), p.file, p.budget),
  'commit.rules': async (p, ctx) => commitRulesView(readProject(p, ctx)),
  'task.cost': async (p, ctx) => (await import('./mcp-cost')).taskCostView(readProject(p, ctx), p.key),
  'cost.summary': async () => (await import('./mcp-cost')).costSummaryView(),
  'visual.check': async (p, ctx) => {
    const project = readProject(p, ctx)
    const mode = p.mode === undefined ? 'compare' : String(p.mode)
    if (mode !== 'compare' && mode !== 'baseline') throw new RpcError('mode is compare or baseline.', -32602)
    const tolerance = p.tolerance === undefined ? undefined : Number(p.tolerance)
    if (tolerance !== undefined && !(tolerance >= 0 && tolerance <= 1))
      throw new RpcError('tolerance is a share of pixels from 0 to 1.', -32602)
    const { visualPages, visualWidths, devUrl } = project.config
    const urls = visualPages?.length ? visualPages : devUrl ? [devUrl] : []
    if (!urls.length)
      throw new RpcError('Projekt nie ma stron regresji wizualnej: zapisz je w Audytach albo ustaw adres deweloperski.')
    const results = await visualCheck({
      projectId: project.id,
      urls,
      widths: visualWidths?.length ? visualWidths : undefined,
      mode,
      ratioTolerance: tolerance
    })
    return { project: project.name, ...summarizeVisual(results, mode) }
  },
  'events.snapshot': async (p, ctx) => {
    const project = p.project !== undefined && p.project !== '' ? readProject(p, ctx) : undefined
    const agents = listTerminals()
      .filter(isAgentPane)
      .map(pane)
      .filter((a) => !project || a.projectId === project.id)
    return { agents, pullRequests: await pullRequestsOf(project?.id) }
  },

  'mcp.write': async (p, ctx) => {
    const tool = String(p.tool ?? '')
    const method = Object.hasOwn(MCP_WRITE_TOOLS, tool) ? MCP_WRITE_TOOLS[tool] : undefined
    if (!method) throw new RpcError(`"${tool}" is not a tool of skribly mcp that changes things.`, -32602)
    const args =
      p.arguments && typeof p.arguments === 'object' && !Array.isArray(p.arguments) ? (p.arguments as Params) : {}
    const write = prepareWrite(tool, args)
    if (!write)
      throw new RpcError(
        `The arguments are longer than ${SHOWN_ARGUMENTS} characters, too long to show in full, so this change is refused. Nothing was changed.`,
        -32602
      )
    const allowed = await askPerson(write, ctx.signal)
    if (!allowed || ctx.signal.aborted)
      throw new RpcError('The person did not allow this change in Skribly Agent. Nothing was changed.', DENIED_CODE)
    return METHODS[method](write.args as Params, ctx)
  },

  notify: (p) => {
    if (!Notification.isSupported()) return { shown: false }
    new Notification({ title: String(p.title ?? 'Skribly'), body: String(p.body ?? '') }).show()
    return { shown: true }
  }
}

export async function callMethod(method: string, params: Params = {}, ctx: Partial<Ctx> = {}): Promise<unknown> {
  const fn = ownMethod(METHODS, method)
  if (!fn) throw new RpcError(`Nieznana metoda: ${method}`, -32601)
  return fn(params || {}, { signal: ctx.signal || new AbortController().signal, caller: ctx.caller, cwd: ctx.cwd })
}

function authorized(header: string | undefined): boolean {
  const given = Buffer.from(String(header || '').replace(/^Bearer\s+/i, ''))
  const expected = Buffer.from(token)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

function handle(req: http.IncomingMessage, res: http.ServerResponse): void {
  const send = (status: number, body: unknown) => {
    if (res.writableEnded) return
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  const host = String(req.headers.host || '')
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) || req.headers.origin) return send(403, { error: 'forbidden' })
  if (!authorized(req.headers.authorization)) return send(401, { error: 'unauthorized' })
  if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true, version: app.getVersion() })
  if (req.method !== 'POST') return send(405, { error: 'method not allowed' })
  let body = ''
  let tooBig = false
  req.setEncoding('utf8')
  req.on('data', (chunk: string) => {
    body += chunk
    if (body.length > 1_000_000) {
      tooBig = true
      req.destroy()
    }
  })
  req.on('end', async () => {
    if (tooBig) return
    let msg: { id?: unknown; method?: string; params?: Params; cwd?: string }
    try {
      msg = JSON.parse(body)
    } catch {
      return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Nieprawidłowy JSON.' } })
    }
    const controller = new AbortController()
    res.on('close', () => {
      if (!res.writableEnded) controller.abort()
    })
    try {
      const caller =
        String(req.headers['x-skribly-terminal'] || req.headers[LEGACY_HEADER_TERMINAL] || msg.params?.caller || '') ||
        undefined
      let cwd: string | undefined
      try {
        cwd = decodeURI(String(req.headers['x-skribly-cwd'] || req.headers[LEGACY_HEADER_CWD] || '')) || undefined
      } catch {
        cwd = undefined
      }
      const result = await callMethod(String(msg.method || ''), msg.params || {}, {
        caller,
        cwd,
        signal: controller.signal
      })
      send(200, { jsonrpc: '2.0', id: msg.id ?? null, result: result ?? null })
    } catch (error) {
      const code = error instanceof RpcError ? error.code : -32000
      send(200, { jsonrpc: '2.0', id: msg.id ?? null, error: { code, message: (error as Error).message } })
    }
  })
}

function writeControlFile(): void {
  writeControlTo(controlFile())
  if (fs.existsSync(path.dirname(legacyControlFile()))) writeControlTo(legacyControlFile())
}

function writeControlTo(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 10)}.tmp`
  try {
    writeControlTemp(tmp, file)
  } catch (error) {
    fs.rmSync(tmp, { force: true })
    throw error
  }
}

function writeControlTemp(tmp: string, file: string): void {
  fs.writeFileSync(
    tmp,
    JSON.stringify(
      { port, token, pid: process.pid, version: app.getVersion(), url: `http://127.0.0.1:${port}/` },
      null,
      2
    ),
    { mode: 0o600, flag: 'wx' }
  )
  fs.renameSync(tmp, file)
  try {
    fs.chmodSync(file, 0o600)
  } catch {}
}

export async function startControl(): Promise<void> {
  if (server || !getSettings().controlApi || isForkBuild()) return
  token = randomBytes(32).toString('hex')
  const srv = http.createServer(handle)
  srv.requestTimeout = 0
  srv.headersTimeout = 30_000
  await new Promise<void>((resolve, reject) => {
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => resolve())
  })
  server = srv
  port = (srv.address() as { port: number }).port
  try {
    writeControlFile()
  } catch {}
  refreshUserShim()
}

export function stopControl(): void {
  if (!server) return
  server.close()
  server.closeAllConnections?.()
  server = undefined
  port = undefined
  for (const file of [controlFile(), legacyControlFile()]) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (data.pid === process.pid) fs.unlinkSync(file)
    } catch {}
  }
}

export async function syncControl(): Promise<void> {
  if (getSettings().controlApi) await startControl().catch(() => undefined)
  else stopControl()
}

export function controlInfo(): ControlInfo {
  const installed = cliInstalled()
  return {
    running: Boolean(server),
    port,
    file: controlFile(),
    cliPath: installed ? userShimPath() : cliScript(),
    cliInstalled: installed
  }
}
