/*
 * The tracker watcher of the app: the timer, the window state, the stored snapshots and the notification around the
 * logic in tracker-watch-core.
 *
 * It polls only while it should: every 30 s while a window has focus, every 5 min while a window is visible without
 * focus, and not at all while every window is hidden or minimised, the screen is locked, the network switch is on, no
 * tracker account has a key, or the setting "Watch trackers for changes" is off. There is one timer at a time and it is
 * set again whenever a window or the screen lock changes, a check runs at once when the app is shown after a long
 * time. Snapshots live in tracker-watch.json in the data folder (no secrets, only hashes, times and short previews of
 * new comments). On a change the file of a started task is rewritten fresh, never through a link (TASK.md and
 * ticket.json; STATE.md, the agent's marker, the AGENTS.md copy, the project profile and the extension rules stay untouched), the renderer gets `tracker:changes`, and a system notification appears when the window has no
 * focus, notifications are on and a tracker change is not the person's own.
 */
import fs from 'node:fs'
import path from 'node:path'
import { BrowserWindow, Notification, app, powerMonitor } from 'electron'
import type { Task, TrackerChange } from '@shared/types'
import { emit } from '../bus'
import { readJson, writeJson } from '../store'
import { client, listAccounts } from './trackers'
import { isNetworkOff, isNetworkSwitchOn } from './network'
import { getSettings, onSettingsChange } from './settings'
import { localTasks, taskMarkdown } from './tasks'
import { keptTail, PROJECT_RULES_HEADING } from './project-rules'
import { PROFILE_HEADING } from '@shared/project-profile'
import { saveTicket } from './ticket-seen'
import { writeFresh } from './task-files'
import { mt } from './ui-language'
import {
  createWatcher,
  emptyState,
  nextDelay,
  type PollContext,
  type StartedTask,
  type WatchState
} from './tracker-watch-core'

const FILE = 'tracker-watch'
const RULES_HEADING = '## Dodatkowe zasady (rozszerzenia Skribly)'

function startedTasks(): StartedTask[] {
  const out: StartedTask[] = []
  for (const t of localTasks()) {
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(t.dir, 'meta.json'), 'utf8')) as { trackerId?: string }
      if (meta.trackerId && meta.trackerId !== 'local') out.push({ trackerId: meta.trackerId, key: t.key, dir: t.dir })
    } catch {}
  }
  return out
}

function rewriteTaskFile(started: StartedTask, task: Task): void {
  const file = path.join(started.dir, 'TASK.md')
  let rules = ''
  try {
    const tail = keptTail(fs.readFileSync(file, 'utf8'), [PROJECT_RULES_HEADING, PROFILE_HEADING, RULES_HEADING])
    if (tail) rules = `\n\n${tail}`
  } catch {}
  const body = taskMarkdown(task).trimEnd()
  writeFresh(file, `${body}${rules}\n`)
  saveTicket(started.dir, task)
}

const watcher = createWatcher({
  accounts: listAccounts,
  client: async (id) => {
    const c = await client(id)
    return { whoami: () => c.whoami(), mine: (since) => c.mine(since), get: (key) => c.get(key) }
  },
  started: startedTasks,
  load: () => readJson<WatchState>(FILE, emptyState()),
  save: (state) => {
    writeJson(FILE, state)
  },
  now: () => Date.now(),
  writeStarted: rewriteTaskFile,
  isOff: isNetworkOff
})

let timer: NodeJS.Timeout | undefined
let running = false
let stopped = true
let locked = false
let lastAt: number | undefined
let wired = false
const watchedWindows = new WeakSet<BrowserWindow>()

const live = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed())

function context(): PollContext {
  return {
    enabled: getSettings().trackerWatch !== false,
    networkOff: isNetworkSwitchOn(),
    hasAccounts: listAccounts().some((a) => a.hasSecret),
    focused: live().some((w) => w.isFocused()),
    visible: live().some((w) => w.isVisible() && !w.isMinimized()),
    locked
  }
}

function schedule(): void {
  if (timer) clearTimeout(timer)
  timer = undefined
  if (stopped) return
  const delay = nextDelay(context(), lastAt, Date.now())
  if (delay === undefined) return
  timer = setTimeout(() => void run(), delay)
}

function tell(changes: TrackerChange[], noticed: Array<{ task: Task }>): void {
  if (!getSettings().notifications || !Notification.isSupported()) return
  if (live().some((w) => w.isFocused())) return
  const sound = getSettings().quiet.sound
  const single = noticed.length === 1 ? changes.find((c) => c.key === noticed[0].task.key) : undefined
  const first = single?.comments.at(-1)
  const n = new Notification({
    title:
      noticed.length === 1
        ? mt('{0} zmieniło się w trackerze', noticed[0].task.key)
        : mt('{0} zadań zmieniło się w trackerze', noticed.length),
    body: first
      ? `${first.author}: ${first.preview}`
      : single?.descriptionChanged
        ? mt('Zmieniono opis zadania.')
        : single?.statusChanged
          ? mt('Status: {0} → {1}', single.statusChanged.from, single.statusChanged.to)
          : mt('Kliknij, żeby zobaczyć listę zadań.'),
    silent: !sound
  })
  n.on('click', () => {
    const win = BrowserWindow.getAllWindows()[0]
    win?.show()
    win?.focus()
    emit('tray:open', { view: 'tasks' })
  })
  n.show()
}

async function run(): Promise<void> {
  if (running || stopped) return
  running = true
  timer = undefined
  try {
    const ctx = context()
    if (ctx.enabled && !ctx.networkOff && ctx.hasAccounts) {
      const result = await watcher.check()
      if (result.changed) {
        const changes = watcher.changes()
        emit('tracker:changes', { changes })
        tell(changes, result.noticed)
      }
    }
  } catch {
  } finally {
    lastAt = Date.now()
    running = false
    schedule()
  }
}

function watchWindow(win: BrowserWindow): void {
  if (watchedWindows.has(win)) return
  watchedWindows.add(win)
  win.on('show', schedule)
  win.on('hide', schedule)
  win.on('minimize', schedule)
  win.on('restore', schedule)
  win.on('focus', schedule)
  win.on('blur', schedule)
}

function wire(): void {
  for (const win of BrowserWindow.getAllWindows()) watchWindow(win)
  if (wired) return
  wired = true
  app.on('browser-window-created', (_event, win) => watchWindow(win))
  onSettingsChange(schedule)
  powerMonitor.on('lock-screen', () => {
    locked = true
    schedule()
  })
  powerMonitor.on('unlock-screen', () => {
    locked = false
    schedule()
  })
  powerMonitor.on('suspend', () => {
    locked = true
    schedule()
  })
  powerMonitor.on('resume', () => {
    locked = false
    schedule()
  })
}

export function startTrackerWatcher(): void {
  stopped = false
  wire()
  schedule()
}

export function stopTrackerWatcher(): void {
  stopped = true
  if (timer) clearTimeout(timer)
  timer = undefined
}

export const trackerWatchKick = (): void => schedule()

export const trackerChanges = (): TrackerChange[] => watcher.changes()

export function trackerChangeSeen(trackerId: string, key: string): void {
  if (watcher.markSeen(trackerId, key)) emit('tracker:changes', { changes: watcher.changes() })
}

export const trackerMe = (trackerId: string): string[] => watcher.me(trackerId)

export const seedTicket = (task: Task): void => watcher.seed(task)

export function acceptOwnChange(trackerId: string, key: string): void {
  void watcher.acceptOwn(trackerId, key).catch(() => undefined)
}
