/*
 * Herdr panel service: reads the Herdr terminal workspace manager through its command line as JSON.
 *
 * Only the list commands (`workspace list`, `agent list`, `pane list`) and `status server` are used to read.
 * The server is probed with `herdr status server --json` first, and nothing is listed when it is not running, so
 * the panel can never start a Herdr server. Two actions are offered, `workspace focus` / `agent focus` and
 * `agent prompt`; nothing here stops, closes, renames or attaches anything. The command runner and the binary
 * lookup can be replaced (setHerdrDeps) so tests feed recorded JSON instead of calling the real Herdr.
 */
import type { HerdrAgent, HerdrSnapshot, HerdrState, HerdrWorkspace } from '@shared/types'
import { run, which, type RunResult } from '../env'

export interface HerdrDeps {
  find: () => string | undefined
  run: (file: string, args: string[], opts?: { timeout?: number }) => Promise<RunResult>
}

const realDeps: HerdrDeps = { find: () => which('herdr'), run }
let deps: HerdrDeps = realDeps

export function setHerdrDeps(next?: Partial<HerdrDeps>): void {
  deps = next ? { ...realDeps, ...next } : realDeps
}

const TIMEOUT = 8000
const STATES: HerdrState[] = ['working', 'blocked', 'done', 'idle']
const PRIORITY: HerdrState[] = ['blocked', 'done', 'working', 'idle', 'unknown']

export const herdrState = (v: unknown): HerdrState => STATES.find((s) => s === v) ?? 'unknown'

const rollUp = (states: HerdrState[]): HerdrState => PRIORITY.find((s) => states.includes(s)) ?? 'unknown'

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback)
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

const records = (v: unknown): Array<Record<string, unknown>> =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []

function resultOf(stdout: string): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    throw new Error('Herdr zwrócił odpowiedź, której nie da się odczytać.')
  }
  const result = (parsed as { result?: unknown } | null)?.result
  if (!result || typeof result !== 'object') throw new Error('Herdr zwrócił odpowiedź, której nie da się odczytać.')
  return result as Record<string, unknown>
}

export function buildWorkspaces(workspaceList: string, agentList: string, paneList: string): HerdrWorkspace[] {
  const labels = new Map<string, string>()
  for (const p of records(resultOf(paneList).panes))
    if (str(p.pane_id) && str(p.label)) labels.set(str(p.pane_id), str(p.label))
  const agents = records(resultOf(agentList).agents)
    .filter((a) => str(a.pane_id))
    .map((a): HerdrAgent & { workspaceId: string } => ({
      workspaceId: str(a.workspace_id) || str(a.pane_id).split(':')[0],
      paneId: str(a.pane_id),
      name: str(a.name) || labels.get(str(a.pane_id)) || str(a.agent) || str(a.pane_id),
      kind: str(a.agent),
      state: herdrState(a.agent_status),
      cwd: str(a.cwd),
      focused: a.focused === true
    }))
  const out: HerdrWorkspace[] = records(resultOf(workspaceList).workspaces)
    .filter((w) => str(w.workspace_id))
    .map((w) => ({
      id: str(w.workspace_id),
      label: str(w.label) || str(w.workspace_id),
      number: num(w.number),
      focused: w.focused === true,
      state: herdrState(w.agent_status),
      paneCount: num(w.pane_count),
      agents: []
    }))
  for (const { workspaceId, ...agent } of agents) {
    let ws = out.find((w) => w.id === workspaceId)
    if (!ws) {
      ws = {
        id: workspaceId,
        label: workspaceId,
        number: 0,
        focused: false,
        state: 'unknown',
        paneCount: 0,
        agents: []
      }
      out.push(ws)
    }
    ws.agents.push(agent)
  }
  for (const ws of out) if (ws.agents.length && ws.state === 'unknown') ws.state = rollUp(ws.agents.map((a) => a.state))
  return out.toSorted((a, b) => a.number - b.number)
}

function failure(r: RunResult): string {
  const text = (r.stderr || r.stdout).trim()
  try {
    const message = (JSON.parse(text) as { error?: { message?: unknown } }).error?.message
    if (typeof message === 'string' && message) return message
  } catch {}
  return text.split('\n')[0] || 'Herdr zgłosił błąd.'
}

export async function herdrSnapshot(): Promise<HerdrSnapshot> {
  const bin = deps.find()
  if (!bin) return { status: 'missing', workspaces: [] }
  const probe = await deps.run(bin, ['status', 'server', '--json'], { timeout: TIMEOUT })
  let server: { running?: unknown; version?: unknown } = {}
  try {
    server = JSON.parse(probe.stdout)
  } catch {}
  if (probe.code !== 0 || server.running !== true) return { status: 'stopped', workspaces: [] }
  const [workspaces, agents, panes] = await Promise.all(
    ['workspace', 'agent', 'pane'].map((group) => deps.run(bin, [group, 'list'], { timeout: TIMEOUT }))
  )
  const bad = [workspaces, agents, panes].find((r) => r.code !== 0)
  if (bad) {
    if (/not running|no server|connect|socket/i.test(bad.stderr)) return { status: 'stopped', workspaces: [] }
    throw new Error(failure(bad))
  }
  return {
    status: 'ready',
    workspaces: buildWorkspaces(workspaces.stdout, agents.stdout, panes.stdout),
    version: str(server.version) || undefined
  }
}

const ID = /^[A-Za-z0-9][\w:.-]{0,63}$/

async function command(args: string[]): Promise<void> {
  const bin = deps.find()
  if (!bin) throw new Error('Herdr nie jest zainstalowany na tym komputerze.')
  const r = await deps.run(bin, args, { timeout: TIMEOUT })
  if (r.code !== 0) throw new Error(failure(r))
}

export async function herdrFocus(kind: 'workspace' | 'agent', id: string): Promise<void> {
  if (kind !== 'workspace' && kind !== 'agent') throw new Error('Nieznany rodzaj celu Herdr.')
  if (!ID.test(id)) throw new Error('Nieprawidłowy identyfikator Herdr.')
  await command([kind, 'focus', id])
}

export async function herdrPrompt(paneId: string, text: string): Promise<void> {
  if (!ID.test(paneId)) throw new Error('Nieprawidłowy identyfikator Herdr.')
  const body = typeof text === 'string' ? text.trim() : ''
  if (!body) throw new Error('Wpisz polecenie dla agenta.')
  if (body.length > 8000) throw new Error('Polecenie dla agenta jest za długie (najwyżej 8000 znaków).')
  if (body.startsWith('-')) throw new Error('Polecenie dla agenta nie może zaczynać się od myślnika.')
  await command(['agent', 'prompt', paneId, body])
}
