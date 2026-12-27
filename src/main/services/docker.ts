/*
 * Manages Docker based development environments for projects.
 * It starts and monitors containers, streams their output, and reports lifecycle changes to the UI.
 * The watcher follows the `docker events` stream and refreshes the container list when it reports a lifecycle event
 * while a window is visible; with every window hidden it only notes that the list is stale and refreshes it when a
 * window is shown or focused. The 15 s `docker ps` interval is only the fallback while monitoring is on and that stream
 * is down, so nothing polls while the window is hidden, and crash and out-of-memory alerts still arrive from the stream.
 */
import { BrowserWindow, Notification, app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type {
  DockerAction,
  DockerAlert,
  DockerComposeAction,
  DockerComposeFile,
  DockerComposeTarget,
  DockerContainer,
  DockerContext,
  DockerImage,
  DockerInfo,
  DockerSettings,
  DockerStats,
  DockerVolume,
  SessionKind,
  TerminalInfo
} from '@shared/types'
import { emit } from '../bus'
import { isQuitting, startChild } from '../children'
import { run, which, type RunResult } from '../env'
import { readJson, writeJson } from '../store'
import {
  AlertClassifier,
  COMPOSE_FILE,
  composeProjectName,
  diffSnapshots,
  isProblem,
  parseContexts,
  parseEvent,
  parseImages,
  parsePs,
  parseStats,
  parseVersion,
  parseVolumes,
  summarizeInspect
} from '@shared/docker'
import { getProject, listProjects } from './projects'
import { createTerminal, quote } from './pty'
import { guard } from './network'
import { DEFAULT_SETTINGS, getSettings } from './settings'
import { mt } from './ui-language'

const isWin = process.platform === 'win32'
const home = os.homedir()

const CANDIDATES = isWin
  ? ['C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe', path.join(home, '.rd', 'bin', 'docker.exe')]
  : [
      '/usr/local/bin/docker',
      '/opt/homebrew/bin/docker',
      path.join(home, '.docker/bin/docker'),
      '/Applications/Docker.app/Contents/Resources/bin/docker',
      path.join(home, '.orbstack/bin/docker'),
      '/Applications/OrbStack.app/Contents/MacOS/xbin/docker',
      path.join(home, '.colima/bin/docker'),
      path.join(home, '.rd/bin/docker'),
      '/usr/bin/docker',
      '/snap/bin/docker'
    ]

let resolvedBin: string | undefined
let resolvedAt = 0

export function dockerBin(force = false): string | undefined {
  if (!force && resolvedBin && Date.now() - resolvedAt < 60_000) return resolvedBin
  resolvedBin =
    which('docker') ||
    CANDIDATES.find((p) => {
      try {
        return fs.statSync(p).isFile()
      } catch {
        return false
      }
    })
  resolvedAt = Date.now()
  return resolvedBin
}

export const dockerSettings = (): DockerSettings => ({ ...DEFAULT_SETTINGS.docker, ...getSettings().docker })

function globalArgs(): string[] {
  const d = dockerSettings()
  if (d.host?.trim()) return ['-H', d.host.trim()]
  if (d.context?.trim()) return ['--context', d.context.trim()]
  return []
}

function requireBin(): string {
  const bin = dockerBin()
  if (!bin) throw new Error('Nie znaleziono polecenia docker. Zainstaluj Docker Desktop, OrbStack albo colima.')
  return bin
}

const docker = (args: string[], opts: { timeout?: number; cwd?: string } = {}): Promise<RunResult> =>
  run(requireBin(), [...globalArgs(), ...args], { timeout: opts.timeout ?? 20_000, cwd: opts.cwd })

const firstError = (r: RunResult): string =>
  (r.stderr || r.stdout).trim().split('\n').filter(Boolean).slice(-3).join(' ') ||
  `docker zakończył się kodem ${r.code}`

async function dockerOk(args: string[], opts: { timeout?: number; cwd?: string } = {}): Promise<string> {
  const r = await docker(args, opts)
  if (r.code !== 0) throw new Error(firstError(r))
  return r.stdout
}

function runMerged(
  args: string[],
  opts: { timeout?: number; cwd?: string; file?: string } = {}
): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    const file = opts.file || requireBin()
    const child = spawn(file, opts.file ? args : [...globalArgs(), ...args], {
      cwd: opts.cwd,
      env: process.env,
      windowsHide: true
    })
    let output = ''
    const add = (d: Buffer) => {
      output += d.toString()
      if (output.length > 2_000_000) output = output.slice(-1_000_000)
    }
    child.stdout.on('data', add)
    child.stderr.on('data', add)
    const timer = setTimeout(() => child.kill(), opts.timeout ?? 30_000)
    child.on('error', (e) => (clearTimeout(timer), resolve({ code: 1, output: output + e.message })))
    child.on('close', (code) => (clearTimeout(timer), resolve({ code: code ?? 1, output })))
  })
}

const ID = /^[a-zA-Z0-9][\w.-]{0,127}$/
function checkId(id: string): string {
  if (!ID.test(id)) throw new Error('Nieprawidłowy identyfikator kontenera.')
  return id
}

const exists = (p: string): boolean => {
  try {
    return fs.existsSync(p)
  } catch {
    return false
  }
}

function engines(): string[] {
  const out: string[] = []
  if (process.platform === 'darwin') {
    if (exists('/Applications/Docker.app')) out.push('Docker Desktop')
    if (exists('/Applications/OrbStack.app')) out.push('OrbStack')
  }
  if (isWin && exists('C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe')) out.push('Docker Desktop')
  if (which('colima')) out.push('colima')
  if (process.platform === 'linux' && which('systemctl')) out.push('systemd')
  return out
}

export async function dockerInfo(): Promise<DockerInfo> {
  const bin = dockerBin(true)
  const list = engines()
  if (!bin) return { installed: false, running: false, engines: list }
  const r = await docker(['version', '--format', '{{json .}}'], { timeout: 8000 })
  const v = parseVersion(r.stdout)
  const d = dockerSettings()
  const running = Boolean(v.server) && r.code === 0
  return {
    installed: true,
    running,
    path: bin,
    clientVersion: v.client,
    serverVersion: v.server,
    context: d.host?.trim() || d.context?.trim() || v.context,
    os: v.os,
    ...(running ? {} : { error: firstError(r) }),
    engines: list
  }
}

const detached = (file: string, args: string[]) => spawn(file, args, { detached: true, stdio: 'ignore' }).unref()

export async function dockerStart(): Promise<string> {
  const list = engines()
  if (process.platform === 'darwin' && list.includes('OrbStack'))
    return (detached('open', ['-a', 'OrbStack']), 'Uruchamiam OrbStack…')
  if (process.platform === 'darwin' && list.includes('Docker Desktop'))
    return (detached('open', ['-a', 'Docker']), 'Uruchamiam Docker Desktop — to może potrwać do minuty.')
  if (isWin && list.includes('Docker Desktop'))
    return (
      detached('C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe', []),
      'Uruchamiam Docker Desktop — to może potrwać do minuty.'
    )
  const colima = which('colima')
  if (colima) {
    detached(colima, ['start'])
    return 'Uruchamiam colima (colima start) — pierwsze uruchomienie może potrwać kilka minut.'
  }
  if (process.platform === 'linux') throw new Error('Uruchom demona poleceniem: sudo systemctl start docker')
  throw new Error('Nie znaleziono Docker Desktop, OrbStack ani colima. Zainstaluj jedno z nich.')
}

let snapshot: DockerContainer[] = []

export async function dockerContainers(): Promise<DockerContainer[]> {
  const list = parsePs(await dockerOk(['ps', '-a', '--no-trunc', '--format', '{{json .}}'], { timeout: 15_000 }))
  accept(list)
  startEvents()
  return list
}

export async function dockerStats(): Promise<DockerStats[]> {
  return parseStats(await dockerOk(['stats', '--no-stream', '--format', '{{json .}}'], { timeout: 30_000 }))
}

const ACTION_ARGS: Record<DockerAction, string[]> = {
  start: ['start'],
  stop: ['stop'],
  restart: ['restart'],
  remove: ['rm', '-f'],
  pause: ['pause'],
  unpause: ['unpause']
}

export async function dockerAction(id: string, action: DockerAction): Promise<void> {
  const args = ACTION_ARGS[action]
  if (!args) throw new Error(`Nieznana akcja: ${action}`)
  checkId(id)
  if (action !== 'start' && action !== 'unpause') {
    const c = findContainer(id)
    classifier.handle({ action: 'stop', id: c?.id || id.slice(0, 12), name: c?.name || id, time: Date.now() })
  }
  await dockerOk([...args, id], { timeout: 60_000 })
  void poll()
}

export async function dockerLogs(id: string, tail = 200): Promise<string> {
  const n = Math.max(1, Math.min(5000, Math.floor(tail)))
  const r = await runMerged(['logs', '--tail', String(n), '--timestamps', checkId(id)], { timeout: 20_000 })
  if (r.code !== 0 && !r.output.trim()) throw new Error(`Nie udało się pobrać logów (kod ${r.code}).`)
  return r.output
}

const findContainer = (id: string): DockerContainer | undefined =>
  snapshot.find((c) => c.id === id || c.id.startsWith(id) || id.startsWith(c.id) || c.name === id)

function projectFor(c?: DockerContainer): string | undefined {
  if (!c?.workingDir) return undefined
  const dir = path.resolve(c.workingDir)
  return listProjects()
    .filter((p) => dir === p.path || dir.startsWith(p.path + path.sep))
    .toSorted((a, b) => b.path.length - a.path.length)[0]?.id
}

function cwdFor(c: DockerContainer | undefined, projectId?: string): { cwd: string; projectId?: string } {
  const pid = projectId || projectFor(c)
  if (pid) {
    try {
      return { cwd: getProject(pid).path, projectId: pid }
    } catch {}
  }
  if (c?.workingDir && exists(c.workingDir)) return { cwd: c.workingDir }
  return { cwd: home }
}

function shellLine(args: string[]): string {
  const bin = which('docker') ? 'docker' : requireBin()
  const head = isWin && bin !== 'docker' ? `& ${quote(bin)}` : quote(bin)
  return [head, ...[...globalArgs(), ...args].map(quote)].join(' ')
}

export async function dockerTerminal(id: string, mode: 'logs' | 'shell', projectId?: string): Promise<TerminalInfo> {
  checkId(id)
  const c = findContainer(id)
  const name = c?.name || id
  const where = cwdFor(c, projectId)
  const args =
    mode === 'logs'
      ? ['logs', '-f', '--tail', '200', id]
      : ['exec', '-it', id, 'sh', '-c', 'command -v bash >/dev/null 2>&1 && exec bash || exec sh']
  return createTerminal({
    kind: 'shell',
    ...where,
    title: mode === 'logs' ? `Logi: ${name}` : `Powłoka: ${name}`,
    command: shellLine(args)
  })
}

export async function dockerFix(
  id: string,
  opts: { agent?: SessionKind; projectId?: string } = {}
): Promise<TerminalInfo> {
  checkId(id)
  const c = findContainer(id)
  const name = c?.name || id
  const [logs, inspect] = await Promise.all([
    dockerLogs(id, 80).catch((e: Error) => `(nie udało się pobrać logów: ${e.message})`),
    dockerOk(['inspect', id], { timeout: 15_000 })
      .then((out) => summarizeInspect(JSON.parse(out)))
      .catch((e: Error) => `(inspect niedostępny: ${e.message})`)
  ])
  const trimmed = logs
    .split('\n')
    .slice(-80)
    .map((l) => (l.length > 400 ? l.slice(0, 400) + '…' : l))
    .join('\n')
  const prompt = [
    `Kontener Dockera „${name}”${c?.project ? ` (compose: ${c.project}${c.service ? `, usługa ${c.service}` : ''})` : ''} ma problem${c ? ` — status: ${c.status}` : ''}.`,
    'Zdiagnozuj przyczynę na podstawie logów i podsumowania inspect poniżej. Sprawdź konfigurację w repozytorium (Dockerfile, docker-compose, zmienne środowiskowe, kod uruchamiany w kontenerze), wyjaśnij, co się dzieje, i zaproponuj poprawkę. Zanim zmienisz pliki albo uruchomisz polecenia docker, opisz plan.',
    `Podsumowanie docker inspect:\n${inspect}`,
    `Ostatnie linie logów (docker logs --tail 80):\n\`\`\`\n${trimmed.trim() || '(brak logów)'}\n\`\`\``
  ].join('\n\n')
  const where = cwdFor(c, opts.projectId)
  return createTerminal({
    kind: opts.agent || getSettings().defaultAgent,
    ...where,
    title: `Diagnoza: ${name}`,
    prompt
  })
}

export function dockerComposeFiles(projectId: string): DockerComposeFile[] {
  const root = getProject(projectId).path
  const out: DockerComposeFile[] = []
  for (const sub of ['', 'docker', '.docker', 'deploy', 'infra']) {
    const dir = path.join(root, sub)
    let names: string[] = []
    try {
      names = fs.readdirSync(dir)
    } catch {
      continue
    }
    for (const name of names
      .filter((n) => COMPOSE_FILE.test(n))
      .toSorted((a, b) => a.length - b.length || a.localeCompare(b))) {
      const full = path.join(dir, name)
      let content = ''
      try {
        content = fs.readFileSync(full, 'utf8').slice(0, 200_000)
      } catch {
        continue
      }
      out.push({ file: path.relative(root, full), path: full, project: composeProjectName(content, dir) })
    }
  }
  return out
}

const COMPOSE_ARGS: Record<DockerComposeAction, string[]> = {
  up: ['up', '-d'],
  down: ['down'],
  restart: ['restart'],
  pull: ['pull'],
  ps: ['ps'],
  stop: ['stop']
}

export async function dockerCompose(target: DockerComposeTarget, action: DockerComposeAction): Promise<string> {
  const sub = COMPOSE_ARGS[action]
  if (!sub) throw new Error(`Nieznana akcja compose: ${action}`)
  if (action === 'up' || action === 'pull') guard('docker-pull')
  const files = (target.files || []).filter((f) => exists(f))
  if (!files.length && !target.project) throw new Error('Brak pliku compose ani nazwy projektu.')
  if (!files.length && (action === 'up' || action === 'pull'))
    throw new Error('Do tej akcji potrzebny jest plik compose — nie znaleziono go na dysku.')
  if (target.project && !/^[\w.-]+$/.test(target.project)) throw new Error('Nieprawidłowa nazwa projektu compose.')
  const cwd = target.cwd && exists(target.cwd) ? target.cwd : files[0] ? path.dirname(files[0]) : home
  const flags = [...files.flatMap((f) => ['-f', f]), ...(target.project ? ['-p', target.project] : [])]
  const timeout = action === 'up' || action === 'pull' ? 15 * 60_000 : 3 * 60_000
  let r = await runMerged(['compose', ...flags, ...sub], { cwd, timeout })
  const legacy = which('docker-compose')
  if (r.code !== 0 && /is not a docker command|unknown command/i.test(r.output) && legacy)
    r = await runMerged([...flags, ...sub], { cwd, timeout, file: legacy })
  void poll()
  if (r.code !== 0)
    throw new Error(
      r.output.trim().split('\n').slice(-4).join('\n') || `docker compose ${action} zakończył się kodem ${r.code}`
    )
  return r.output
}

export const dockerImages = async (): Promise<DockerImage[]> =>
  parseImages(await dockerOk(['image', 'ls', '--format', '{{json .}}']))

export async function dockerImagesPrune(all = false): Promise<string> {
  return (await dockerOk(['image', 'prune', '-f', ...(all ? ['-a'] : [])], { timeout: 5 * 60_000 })).trim()
}

export const dockerVolumes = async (): Promise<DockerVolume[]> =>
  parseVolumes(await dockerOk(['volume', 'ls', '--format', '{{json .}}']))

export async function dockerContexts(): Promise<DockerContext[]> {
  const r = await run(requireBin(), ['context', 'ls', '--format', '{{json .}}'], { timeout: 10_000 })
  if (r.code !== 0) throw new Error(firstError(r))
  const chosen = dockerSettings().context?.trim()
  return parseContexts(r.stdout).map((c) =>
    Object.assign({}, c, {
      name: c.name.replace(/ \*$/, ''),
      current: chosen ? c.name.replace(/ \*$/, '') === chosen : c.current
    })
  )
}

const ALERTS = 'docker-alerts'
const MAX_ALERTS = 50
let alerts: DockerAlert[] | undefined
const alertList = (): DockerAlert[] => (alerts ??= readJson<DockerAlert[]>(ALERTS, []))

export const dockerAlerts = async (): Promise<DockerAlert[]> => alertList()
export async function dockerAlertsClear(): Promise<void> {
  alerts = []
  writeJson(ALERTS, alerts)
}

const classifier = new AlertClassifier()

function raise(alert: DockerAlert): void {
  if (!dockerSettings().notifyOn.includes(alert.kind)) return
  const c = findContainer(alert.containerId)
  if (c?.project && !alert.project) alert.project = c.project
  alerts = [alert, ...alertList()].slice(0, MAX_ALERTS)
  writeJson(ALERTS, alerts)
  emit('docker:alert', alert)
  if (!getSettings().notifications || !Notification.isSupported()) return
  if (BrowserWindow.getAllWindows().some((w) => w.isFocused())) return
  const n = new Notification({
    title: alert.project ? `Docker · ${alert.project}` : 'Docker',
    body: mt(alert.message),
    silent: !getSettings().quiet.sound
  })
  n.on('click', () => {
    const win = BrowserWindow.getAllWindows()[0]
    win?.show()
    win?.focus()
    emit('docker:open', { containerId: alert.containerId })
  })
  n.show()
  if (process.platform === 'darwin') app.dock?.bounce('informational')
}

let available = false
let signature = ''

function accept(next: DockerContainer[]): void {
  const sig = JSON.stringify(next.map((c) => [c.id, c.name, c.state, c.health, c.exitCode, c.ports.length]))
  snapshot = next
  stale = false
  const wasAvailable = available
  available = true
  if (sig !== signature || !wasAvailable) {
    signature = sig
    emitChanged()
  }
}

function emitChanged(): void {
  emit('docker:changed', {
    containers: snapshot,
    problems: available ? snapshot.filter(isProblem).length : 0,
    available
  })
}

let events: ChildProcess | undefined
let eventsKey = ''
let eventsSince = 0
let backoff = 2000
let restartTimer: NodeJS.Timeout | undefined
let pollTimer: NodeJS.Timeout | undefined
let refreshTimer: NodeJS.Timeout | undefined
let aliveTimer: NodeJS.Timeout | undefined
let polling = false
let stopped = true
let stale = false
let windowsWatched = false
const watchedWindows = new WeakSet<BrowserWindow>()

const FALLBACK_EVERY = 15_000
const ALIVE_AFTER = 2000

const monitoring = (): boolean => !stopped && dockerSettings().enabled && Boolean(dockerBin())

function fallback(on: boolean): void {
  if (on && monitoring()) pollTimer ??= setInterval(() => void poll(), FALLBACK_EVERY)
  else if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = undefined
  }
}

const windowShown = (): boolean =>
  BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.isVisible() && !w.isMinimized())

function refreshSoon(): void {
  if (!windowShown()) {
    stale = true
    return
  }
  if (refreshTimer) clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => void poll(), 700)
}

function onWindowShown(): void {
  if (!stale || stopped) return
  stale = false
  void poll()
}

function watchWindow(win: BrowserWindow): void {
  if (watchedWindows.has(win)) return
  watchedWindows.add(win)
  win.on('show', onWindowShown)
  win.on('restore', onWindowShown)
  win.on('focus', onWindowShown)
}

function watchWindows(): void {
  for (const win of BrowserWindow.getAllWindows()) watchWindow(win)
  if (windowsWatched) return
  windowsWatched = true
  app.on('browser-window-created', (_event, win) => watchWindow(win))
}

const watchKey = (): string => {
  const d = dockerSettings()
  return d.enabled ? `${dockerBin() || ''}|${d.host || ''}|${d.context || ''}` : ''
}

function stopEvents(): void {
  if (restartTimer) clearTimeout(restartTimer)
  restartTimer = undefined
  if (aliveTimer) clearTimeout(aliveTimer)
  aliveTimer = undefined
  const child = events
  events = undefined
  eventsKey = ''
  child?.kill()
}

const eventsAlive = (): boolean => Boolean(events && events.exitCode === null && Date.now() - eventsSince > ALIVE_AFTER)

const LIFECYCLE = /^(create|start|restart|die|stop|kill|oom|pause|unpause|destroy|rename|health_status)/

function startEvents(): void {
  const bin = dockerBin()
  if (!bin || events || restartTimer || stopped || isQuitting()) return
  const key = watchKey()
  const child = startChild(() =>
    spawn(bin, [...globalArgs(), 'events', '--format', '{{json .}}', '--filter', 'type=container'], {
      env: process.env,
      windowsHide: true
    })
  )
  events = child
  eventsKey = key
  eventsSince = Date.now()
  if (aliveTimer) clearTimeout(aliveTimer)
  aliveTimer = setTimeout(() => {
    aliveTimer = undefined
    if (events === child && child.exitCode === null) fallback(false)
  }, ALIVE_AFTER + 1)
  let rest = ''
  child.stdout.on('data', (d: Buffer) => {
    rest += d.toString()
    const lines = rest.split('\n')
    rest = lines.pop() || ''
    for (const line of lines) {
      const ev = parseEvent(line)
      if (!ev) continue
      backoff = 2000
      for (const a of classifier.handle(ev)) raise(a)
      if (LIFECYCLE.test(ev.action)) refreshSoon()
    }
  })
  child.stderr.on('data', () => undefined)
  const restart = () => {
    if (events !== child) return
    events = undefined
    if (stopped) return
    fallback(true)
    restartTimer = setTimeout(() => {
      restartTimer = undefined
      startEvents()
    }, backoff)
    backoff = Math.min(backoff * 2, 60_000)
  }
  child.on('error', restart)
  child.on('close', restart)
}

async function poll(): Promise<void> {
  if (polling || stopped || isQuitting()) return
  polling = true
  try {
    const d = dockerSettings()
    if (!d.enabled || !dockerBin()) {
      fallback(false)
      stopEvents()
      if (available) {
        available = false
        emitChanged()
      }
      return
    }
    if (eventsKey && eventsKey !== watchKey()) stopEvents()
    const r = await docker(['ps', '-a', '--no-trunc', '--format', '{{json .}}'], { timeout: 12_000 })
    if (r.code !== 0) {
      if (!events) fallback(true)
      if (available) {
        available = false
        emitChanged()
      }
      return
    }
    const next = parsePs(r.stdout)
    if (!eventsAlive() && available) for (const a of diffSnapshots(snapshot, next, classifier, Date.now())) raise(a)
    accept(next)
    startEvents()
    if (!events) fallback(true)
  } catch {
  } finally {
    polling = false
  }
}

export function startDockerWatcher(): void {
  if (isQuitting()) return
  stopped = false
  watchWindows()
  void poll()
}

export function stopDockerWatcher(): void {
  stopped = true
  fallback(false)
  if (refreshTimer) clearTimeout(refreshTimer)
  stopEvents()
}

export function dockerSettingsChanged(): void {
  stopEvents()
  signature = ''
  void poll()
}
