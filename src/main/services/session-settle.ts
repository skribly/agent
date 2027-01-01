/*
 * Settles finished agent sessions by itself when Settings → Sessions & control asks for it: after a chosen number of
 * days without activity (settleAfterDays) or once the pull request of the session's branch is merged (settleMerged).
 *
 * Settling only sets the mark of session-park.ts, which the person can undo from the session; the repository's own
 * `settle` command runs only when a person settles a session by hand. The time of the last activity of each session (a
 * turn, a question or typed text) is kept in session-activity.json, because a pane that comes back after a restart
 * looks new; the output of such a pane while it starts is not activity. Opening a settled session again counts as
 * activity. For merges `gh` is asked about the branch checked out in the session's folder, never for a base branch, and
 * a merge counts only when the commit in the folder is part of the merged pull request. The check runs every ten
 * minutes, only while a window is visible, and asks `gh` only with the setting on and the network allowed.
 *
 * The same times serve the reminder about a session that was left (session-left.ts). The renderer asks for them with
 * the ids it shows, chats included; a session it asks about for the first time starts to count at that moment, so an
 * old one is never reported by surprise. A later activity is sent as the session:activity event, at most once a minute
 * for a session. The times of sessions that are gone are dropped at the next start.
 */
import { BrowserWindow } from 'electron'
import {
  canSettle,
  inactiveFor,
  mergedHeads,
  parsePulls,
  sanitizeActivities,
  type SessionActivities
} from '@shared/session-settle'
import { appHasOpenWindow } from '@shared/pr-watch'
import type { Settings, TerminalInfo } from '@shared/types'
import { emit } from '../bus'
import { run, which } from '../env'
import { eachSequential } from '../sequential'
import { readJson, writeJson } from '../store'
import { ghRun } from './gh-account'
import { guard, isNetworkSwitchOn } from './network'
import { getProject } from './projects'
import { lastInputAt, listTerminals, terminalEvents } from './pty'
import { listParks, setPark } from './session-park'
import { getSettings, onSettingsChange } from './settings'

const FILE = 'session-activity'
const CHECK_MS = 10 * 60_000
const FIRST_MS = 60_000
const SAVE_MS = 2000
const TELL_MS = 60_000
const BASES = new Set(['main', 'master', 'develop'])

let activities: SessionActivities | undefined
let sweeping = false
let saving: ReturnType<typeof setTimeout> | undefined
const settledIn = new Set<string>()
const toldAt = new Map<string, number>()

const current = (): SessionActivities => (activities ??= sanitizeActivities(readJson<SessionActivities>(FILE, {})))

function save(): void {
  clearTimeout(saving)
  saving = undefined
  try {
    writeJson(FILE, current())
  } catch {
    return
  }
}

function note(id: string, patch: Partial<SessionActivities[string]>): void {
  const known = current()
  activities = { ...known, [id]: { ...(known[id] ?? { at: Date.now() }), ...patch } }
  saving ??= setTimeout(save, SAVE_MS)
  if (patch.at === undefined || patch.at - (toldAt.get(id) ?? 0) < TELL_MS) return
  toldAt.set(id, patch.at)
  emit('session:activity', { id, at: patch.at })
}

export function onSessionStatus(info: TerminalInfo): void {
  if (info.status === 'idle' || info.status === 'done' || info.status === 'exited') settledIn.add(info.id)
  else if ((info.status === 'working' || info.status === 'blocked') && (!info.restored || settledIn.has(info.id)))
    note(info.id, { at: Date.now() })
}

export const sessionUsed = (id: string): void => note(id, { at: Date.now() })

function refresh(ids: readonly string[], now: number): SessionActivities {
  const known = current()
  const late = ids.flatMap((id) => {
    const at = Math.max(known[id]?.at ?? now, lastInputAt(id))
    return at === known[id]?.at ? [] : [[id, { ...known[id], at }] as const]
  })
  if (late.length) activities = { ...known, ...Object.fromEntries(late) }
  return current()
}

export function sessionActivity(ids: readonly string[]): Record<string, number> {
  const before = current()
  const known = refresh(ids, Date.now())
  if (known !== before) saving ??= setTimeout(save, SAVE_MS)
  return Object.fromEntries(ids.map((id) => [id, known[id].at]))
}

export function pruneActivities(live: Iterable<string>): void {
  const keep = new Set(live)
  const known = Object.entries(current())
  const kept = known.filter(([id]) => keep.has(id))
  if (kept.length === known.length) return
  activities = Object.fromEntries(kept)
  saving ??= setTimeout(save, SAVE_MS)
}

const windowsOpen = (): boolean =>
  appHasOpenWindow(
    BrowserWindow.getAllWindows().map((w) => ({
      destroyed: w.isDestroyed(),
      visible: !w.isDestroyed() && w.isVisible(),
      minimized: !w.isDestroyed() && w.isMinimized()
    }))
  )

const gitOut = async (cwd: string, args: string[]): Promise<string> => {
  const r = await run('git', args, { cwd, timeout: 15_000 })
  return r.code === 0 ? r.stdout.trim() : ''
}

async function mergedPull(t: TerminalInfo): Promise<string | undefined> {
  const gh = which('gh')
  if (!gh || !t.projectId || t.machine) return undefined
  const base = getProject(t.projectId).config.baseBranch
  const branch = await gitOut(t.cwd, ['branch', '--show-current'])
  if (!branch || branch === base || BASES.has(branch)) return undefined
  const head = await gitOut(t.cwd, ['rev-parse', 'HEAD'])
  if (!head || current()[t.id]?.merged === head) return undefined
  guard('pull-requests')
  const r = await ghRun(
    gh,
    ['pr', 'list', '--head', branch, '--state', 'all', '--limit', '10', '--json', 'state,headRefOid'],
    { cwd: t.cwd, timeout: 20_000 }
  )
  if (r.code !== 0) return undefined
  let part = false
  await eachSequential(mergedHeads(parsePulls(JSON.parse(r.stdout) as unknown)), async (tip) => {
    if (part) return
    part =
      tip === head ||
      (await run('git', ['merge-base', '--is-ancestor', head, tip], { cwd: t.cwd, timeout: 15_000 })).code === 0
  })
  return part ? head : undefined
}

const open = (id: string): TerminalInfo | undefined =>
  listTerminals().find((t) => t.id === id && canSettle(t, listParks()[id], Date.now()))

export async function sweepSessions(settings: Pick<Settings, 'settleAfterDays' | 'settleMerged'>): Promise<string[]> {
  const settled: string[] = []
  const list = listTerminals()
  refresh(
    list.map((t) => t.id),
    Date.now()
  )
  await eachSequential(list, async ({ id }) => {
    const t = open(id)
    if (!t) return
    if (!inactiveFor(current()[id], settings.settleAfterDays, Date.now())) {
      if (!settings.settleMerged || isNetworkSwitchOn()) return
      const merged = await mergedPull(t).catch(() => undefined)
      if (!merged || !open(id)) return
      note(id, { merged })
    }
    setPark(id, { settledAt: Date.now() })
    settled.push(id)
  })
  save()
  return settled
}

async function check(): Promise<void> {
  const settings = getSettings()
  if (sweeping || !windowsOpen() || (!settings.settleAfterDays && !settings.settleMerged)) return
  sweeping = true
  try {
    await sweepSessions(settings)
  } catch {
    return
  } finally {
    sweeping = false
  }
}

const choice = (s: Settings): string => `${s.settleAfterDays}:${s.settleMerged}`

export function watchSessionSettle(): () => void {
  let chosen = choice(getSettings())
  terminalEvents.on('status', onSessionStatus)
  const first = setTimeout(() => void check(), FIRST_MS)
  const timer = setInterval(() => void check(), CHECK_MS)
  const off = onSettingsChange((s) => {
    if (choice(s) === chosen) return
    chosen = choice(s)
    void check()
  })
  return () => {
    clearTimeout(first)
    clearInterval(timer)
    off()
    terminalEvents.off('status', onSessionStatus)
  }
}
