/*
 * This module parses Docker command output and classifies container activity and alerts.
 * Docker views, services, and tests use these shared models and parsing helpers.
 *
 * Pure Docker logic shared by the main process and the interface: parsing of CLI output (`--format '{{json .}}'`) and the
 * classification of events into alerts. No Electron and no processes, so it can be tested.
 * Notes. JSON lines are one per object and damaged lines are skipped. Docker joins values that hold a comma (such as
 * config_files) with commas, so they are glued back. Ports are deduplicated between IPv4 and IPv6. Relative times ("3
 * minutes ago", "About an hour ago") become seconds. Old Docker versions have no State field, so it is derived from the
 * status. The same kind of alert for the same container fires at most once per suppression window. A stop by the user
 * (stop or kill) shortly before `die` is not a crash; exit codes after a user stop are SIGINT, SIGKILL after the stop
 * timeout and SIGTERM. Restarts are counted in a sliding window, and while a restart loop alert is recent the single
 * crashes are muted. A container needs attention (the status bar counter and the "Problems" filter) by its state. Without
 * an event stream, two `docker ps` readings are compared: a running container that exited with an error is a crash, a new
 * unhealthy is unhealthy, restarting feeds the loop counter. `docker version --format json` also works without the daemon
 * (no `Server`). The compose project name is the `name:` field of the file or the folder name, as `docker compose` counts
 * it. The summary of `docker inspect` for an agent holds state, exit code, OOM, restarts, health check, command and mounts;
 * environment variables appear with names only, because values may hold secrets.
 */

import type {
  DockerAlert,
  DockerAlertKind,
  DockerContainer,
  DockerContext,
  DockerImage,
  DockerPort,
  DockerState,
  DockerStats,
  DockerVolume
} from '@shared/types'

export function parseJsonLines<T = Record<string, unknown>>(text: string): T[] {
  const out: T[] = []
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim()
    if (!t.startsWith('{')) continue
    try {
      out.push(JSON.parse(t) as T)
    } catch {}
  }
  return out
}

export function parseLabels(text: string | Record<string, string> | undefined): Record<string, string> {
  if (!text) return {}
  if (typeof text === 'object') return { ...text }
  const out: Record<string, string> = {}
  let last = ''
  for (const part of text.split(',')) {
    const eq = part.indexOf('=')
    if (eq > 0 && /^[\w][\w./-]*$/.test(part.slice(0, eq))) {
      last = part.slice(0, eq)
      out[last] = part.slice(eq + 1)
    } else if (last) {
      out[last] += ',' + part
    }
  }
  return out
}

export function parsePorts(text: string | undefined): DockerPort[] {
  if (!text) return []
  const out: DockerPort[] = []
  const seen = new Set<string>()
  for (const raw of text.split(',')) {
    const part = raw.trim()
    if (!part) continue
    const m = part.match(/^(?:(.*):(\d+)(?:-(\d+))?->)?(\d+)(?:-\d+)?\/(\w+)$/)
    if (!m) continue
    const [, ip, hostPort, , containerPort, proto] = m
    const key = `${hostPort || ''}:${containerPort}/${proto}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      ...(ip !== undefined ? { ip: ip || undefined } : {}),
      ...(hostPort ? { hostPort: Number(hostPort) } : {}),
      containerPort: Number(containerPort),
      proto
    })
  }
  return out
}

const UNIT: Record<string, number> = {
  second: 1,
  minute: 60,
  hour: 3600,
  day: 86400,
  week: 604800,
  month: 2592000,
  year: 31536000
}

export function parseAgo(text: string): number | undefined {
  const t = text.toLowerCase()
  if (/less than a second/.test(t)) return 0
  const m = t.match(/(about an?|an?|\d+)\s+(second|minute|hour|day|week|month|year)s?/)
  if (!m) return undefined
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : 1
  return n * UNIT[m[2]]
}

const STATES: ReadonlySet<DockerState> = new Set([
  'running',
  'exited',
  'restarting',
  'paused',
  'created',
  'dead',
  'removing'
])

export function parsePsLine(raw: Record<string, unknown>): DockerContainer {
  const status = String(raw.Status || '')
  const labels = parseLabels(raw.Labels as string)
  let state = String(raw.State || '').toLowerCase() as DockerState
  if (!STATES.has(state)) {
    state = /^up/i.test(status)
      ? /\(paused\)/i.test(status)
        ? 'paused'
        : 'running'
      : /^restarting/i.test(status)
        ? 'restarting'
        : /^exited/i.test(status)
          ? 'exited'
          : /^created/i.test(status)
            ? 'created'
            : /^dead/i.test(status)
              ? 'dead'
              : 'exited'
  }
  const health = /\(unhealthy\)/i.test(status)
    ? 'unhealthy'
    : /\(healthy\)/i.test(status)
      ? 'healthy'
      : /health: starting/i.test(status)
        ? 'starting'
        : undefined
  const exit = status.match(/^(?:Exited|Restarting) \((-?\d+)\)/i)
  const finished = /^exited/i.test(status) ? parseAgo(status.replace(/^exited \(-?\d+\)\s*/i, '')) : undefined
  const configFiles = labels['com.docker.compose.project.config_files']
  return {
    id: String(raw.ID || '').slice(0, 12),
    name: String(raw.Names || '')
      .split(',')[0]
      .replace(/^\//, ''),
    image: String(raw.Image || ''),
    state,
    status,
    ...(health ? { health } : {}),
    ...(exit ? { exitCode: Number(exit[1]) } : {}),
    ...(finished !== undefined ? { finishedAgo: finished } : {}),
    ports: parsePorts(raw.Ports as string),
    createdAt: raw.CreatedAt ? String(raw.CreatedAt) : undefined,
    runningFor: raw.RunningFor ? String(raw.RunningFor) : undefined,
    project: labels['com.docker.compose.project'] || undefined,
    service: labels['com.docker.compose.service'] || undefined,
    workingDir: labels['com.docker.compose.project.working_dir'] || undefined,
    configFiles: configFiles ? configFiles.split(',').filter(Boolean) : undefined
  }
}

export const parsePs = (text: string): DockerContainer[] =>
  parseJsonLines(text)
    .map(parsePsLine)
    .filter((c) => c.id)

const pct = (v: unknown): number => {
  const n = parseFloat(String(v ?? '').replace('%', ''))
  return Number.isFinite(n) ? n : 0
}

export function parseStatsLine(raw: Record<string, unknown>): DockerStats {
  const pids = parseInt(String(raw.PIDs ?? ''), 10)
  return {
    id: String(raw.ID || raw.Container || '').slice(0, 12),
    name: String(raw.Name || ''),
    cpu: pct(raw.CPUPerc),
    memUsage: String(raw.MemUsage || ''),
    memPerc: pct(raw.MemPerc),
    netIO: raw.NetIO ? String(raw.NetIO) : undefined,
    blockIO: raw.BlockIO ? String(raw.BlockIO) : undefined,
    ...(Number.isFinite(pids) ? { pids } : {})
  }
}

export const parseStats = (text: string): DockerStats[] =>
  parseJsonLines(text)
    .map(parseStatsLine)
    .filter((s) => s.id)

export const parseImages = (text: string): DockerImage[] =>
  parseJsonLines(text).map((r) => ({
    id: String(r.ID || ''),
    repository: String(r.Repository || '<none>'),
    tag: String(r.Tag || '<none>'),
    size: String(r.Size || ''),
    createdSince: String(r.CreatedSince || '')
  }))

export const parseVolumes = (text: string): DockerVolume[] =>
  parseJsonLines(text).map((r) => ({
    name: String(r.Name || ''),
    driver: String(r.Driver || ''),
    mountpoint: r.Mountpoint ? String(r.Mountpoint) : undefined
  }))

export const parseContexts = (text: string): DockerContext[] =>
  parseJsonLines(text).map((r) => ({
    name: String(r.Name || ''),
    current: r.Current === true || r.Current === 'true' || String(r.Name || '').endsWith(' *'),
    endpoint: String(r.DockerEndpoint || ''),
    description: r.Description ? String(r.Description) : undefined
  }))

export interface DockerEvent {
  action: string
  id: string
  name: string
  image?: string
  exitCode?: number
  project?: string
  time: number
}

export function parseEvent(line: string): DockerEvent | undefined {
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(line.trim())
  } catch {
    return undefined
  }
  if (raw.Type && raw.Type !== 'container') return undefined
  const actor = (raw.Actor || {}) as { ID?: string; Attributes?: Record<string, string> }
  const attrs = actor.Attributes || {}
  const action = String(raw.Action || raw.status || '')
  const id = String(actor.ID || raw.id || '').slice(0, 12)
  if (!action || !id) return undefined
  const nano = Number(raw.timeNano)
  const time = Number.isFinite(nano) && nano > 0 ? Math.floor(nano / 1e6) : Number(raw.time || 0) * 1000 || Date.now()
  const code = attrs.exitCode !== undefined ? Number(attrs.exitCode) : undefined
  return {
    action,
    id,
    name: attrs.name || id,
    image: attrs.image || (raw.from ? String(raw.from) : undefined),
    ...(code !== undefined && Number.isFinite(code) ? { exitCode: code } : {}),
    project: attrs['com.docker.compose.project'] || undefined,
    time
  }
}

export const RESTART_WINDOW = 2 * 60_000
export const RESTART_THRESHOLD = 3
export const ALERT_COOLDOWN = 5 * 60_000
const INTENT_WINDOW = 20_000

export class RestartTracker {
  private hits = new Map<string, number[]>()
  constructor(private window = RESTART_WINDOW) {}
  record(id: string, time: number): number {
    const list = (this.hits.get(id) || []).filter((t) => time - t < this.window)
    list.push(time)
    this.hits.set(id, list)
    return list.length
  }
  count(id: string, time: number): number {
    return (this.hits.get(id) || []).filter((t) => time - t < this.window).length
  }
  reset(id: string): void {
    this.hits.delete(id)
  }
}

const MESSAGES: Record<DockerAlertKind, (name: string, code?: number, n?: number) => string> = {
  crash: (name, code) => `Kontener ${name} zakończył się błędem (kod ${code}).`,
  oom: (name) => `Kontenerowi ${name} zabrakło pamięci (OOM).`,
  unhealthy: (name) => `Kontener ${name} nie przechodzi health checka.`,
  'restart-loop': (name, _c, n) => `Kontener ${name} restartuje się w pętli (${n}× w 2 min).`
}

let alertSeq = 0
export function makeAlert(
  kind: DockerAlertKind,
  c: { id: string; name: string; project?: string },
  time: number,
  extra: { exitCode?: number; restarts?: number } = {}
): DockerAlert {
  return {
    id: `${time.toString(36)}-${(++alertSeq).toString(36)}`,
    kind,
    containerId: c.id,
    container: c.name,
    ...(c.project ? { project: c.project } : {}),
    message: MESSAGES[kind](c.name, extra.exitCode, extra.restarts),
    ...(extra.exitCode !== undefined ? { exitCode: extra.exitCode } : {}),
    at: new Date(time).toISOString()
  }
}

export class AlertClassifier {
  readonly restarts = new RestartTracker()
  private intent = new Map<string, number>()
  private last = new Map<string, number>()

  private fire(kind: DockerAlertKind, key: string, time: number): boolean {
    const prev = this.last.get(`${kind}:${key}`)
    if (prev !== undefined && time - prev < ALERT_COOLDOWN) return false
    this.last.set(`${kind}:${key}`, time)
    return true
  }

  private recent(kind: DockerAlertKind, id: string, time: number, within = ALERT_COOLDOWN): boolean {
    const prev = this.last.get(`${kind}:${id}`)
    return prev !== undefined && time - prev < within
  }

  private looping(id: string, time: number): boolean {
    return this.recent('restart-loop', id, time)
  }

  handle(ev: DockerEvent): DockerAlert[] {
    const { action, id, time } = ev
    const who = { id, name: ev.name, project: ev.project }
    if (action === 'stop' || action === 'kill' || action === 'destroy') {
      this.intent.set(id, time)
      if (action === 'destroy') this.restarts.reset(id)
      return []
    }
    if (action === 'oom') return this.fire('oom', id, time) ? [makeAlert('oom', who, time)] : []
    if (action.startsWith('health_status')) {
      return /unhealthy/.test(action) && this.fire('unhealthy', id, time) ? [makeAlert('unhealthy', who, time)] : []
    }
    if (action === 'die') {
      const intended = time - (this.intent.get(id) ?? -Infinity) < INTENT_WINDOW
      this.intent.delete(id)
      if (intended) return []
      const out: DockerAlert[] = []
      const n = this.restarts.record(id, time)
      if (n >= RESTART_THRESHOLD && this.fire('restart-loop', id, time))
        out.push(makeAlert('restart-loop', who, time, { restarts: n }))
      else if (
        ev.exitCode !== undefined &&
        ev.exitCode !== 0 &&
        !this.looping(id, time) &&
        !this.recent('oom', id, time) &&
        this.fire('crash', id, time)
      )
        out.push(makeAlert('crash', who, time, { exitCode: ev.exitCode }))
      return out
    }
    return []
  }
}

const STOP_CODES = new Set([0, 130, 137, 143])

export function isProblem(c: DockerContainer): boolean {
  if (c.health === 'unhealthy' || c.state === 'restarting' || c.state === 'dead') return true
  if (c.state === 'exited' && c.exitCode !== undefined && !STOP_CODES.has(c.exitCode))
    return c.finishedAgo === undefined || c.finishedAgo < 86_400
  return false
}

export function diffSnapshots(
  prev: DockerContainer[],
  next: DockerContainer[],
  classifier: AlertClassifier,
  time: number
): DockerAlert[] {
  const before = new Map(prev.map((c) => [c.id, c]))
  const out: DockerAlert[] = []
  for (const c of next) {
    const p = before.get(c.id)
    if (!p) continue
    if (c.health === 'unhealthy' && p.health !== 'unhealthy')
      out.push(
        ...classifier.handle({ action: 'health_status: unhealthy', id: c.id, name: c.name, project: c.project, time })
      )
    const crashed =
      c.state === 'dead' || (c.state === 'exited' && c.exitCode !== undefined && !STOP_CODES.has(c.exitCode))
    const died =
      (p.state === 'running' && (crashed || c.state === 'restarting')) ||
      (c.state === 'restarting' && p.state !== 'restarting')
    if (died)
      out.push(
        ...classifier.handle({
          action: 'die',
          id: c.id,
          name: c.name,
          project: c.project,
          exitCode: c.exitCode ?? 1,
          time
        })
      )
  }
  return out
}

export function parseVersion(stdout: string): { client?: string; server?: string; context?: string; os?: string } {
  const line = stdout.split(/\r?\n/).find((l) => l.trim().startsWith('{'))
  if (!line) return {}
  try {
    const v = JSON.parse(line) as {
      Client?: { Version?: string; Context?: string }
      Server?: { Version?: string; Os?: string; Platform?: { Name?: string } } | null
    }
    return {
      client: v.Client?.Version,
      server: v.Server?.Version || undefined,
      context: v.Client?.Context,
      os: v.Server?.Platform?.Name || v.Server?.Os
    }
  } catch {
    return {}
  }
}

export function composeProjectName(content: string, dir: string): string {
  const m = content.match(/^name:\s*["']?([\w.-]+)["']?\s*$/m)
  if (m) return m[1].toLowerCase()
  const base = dir.split(/[\\/]/).findLast(Boolean) || 'default'
  return base.toLowerCase().replace(/[^a-z0-9_-]/g, '')
}

export const COMPOSE_FILE = /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/i

interface Inspect {
  Name?: string
  Image?: string
  RestartCount?: number
  State?: {
    Status?: string
    Restarting?: boolean
    ExitCode?: number
    OOMKilled?: boolean
    Error?: string
    StartedAt?: string
    FinishedAt?: string
    Health?: unknown
  }
  Config?: {
    Image?: string
    Entrypoint?: string[]
    Cmd?: string[]
    WorkingDir?: string
    Env?: string[]
    Labels?: Record<string, string>
  }
  HostConfig?: { RestartPolicy?: { Name?: string }; Memory?: number }
  Mounts?: Array<{ Source?: string; Name?: string; Destination?: string }>
}

export function summarizeInspect(raw: unknown): string {
  const c = (Array.isArray(raw) ? raw[0] : raw) as Inspect | undefined
  if (!c) return '(brak danych inspect)'
  const st = c.State || {}
  const cfg = c.Config || {}
  const host = c.HostConfig || {}
  const health = st.Health as
    { Status?: string; FailingStreak?: number; Log?: Array<{ ExitCode?: number; Output?: string }> } | undefined
  const lines = [
    `Nazwa: ${String(c.Name || '').replace(/^\//, '')}`,
    `Obraz: ${cfg.Image || c.Image || '?'}`,
    `Stan: ${st.Status || '?'}${st.Restarting ? ' (restartuje)' : ''}, kod wyjścia: ${st.ExitCode ?? '?'}${st.OOMKilled ? ', OOMKilled: tak' : ''}${st.Error ? `, błąd: ${st.Error}` : ''}`,
    `Start: ${st.StartedAt || '?'}, koniec: ${st.FinishedAt || '?'}`,
    `Liczba restartów: ${c.RestartCount ?? 0}, polityka: ${host.RestartPolicy?.Name || 'no'}`,
    host.Memory ? `Limit pamięci: ${Math.round(host.Memory / 1024 / 1024)} MiB` : '',
    `Polecenie: ${[...(cfg.Entrypoint || []), ...(cfg.Cmd || [])].join(' ') || '?'}`,
    cfg.WorkingDir ? `Katalog roboczy: ${cfg.WorkingDir}` : '',
    cfg.Env?.length
      ? `Zmienne środowiskowe (tylko nazwy): ${(cfg.Env as string[]).map((e) => e.split('=')[0]).join(', ')}`
      : '',
    c.Mounts?.length
      ? `Montowania: ${(c.Mounts as Array<{ Source?: string; Name?: string; Destination?: string }>).map((m) => `${m.Source || m.Name} → ${m.Destination}`).join('; ')}`
      : '',
    cfg.Labels?.['com.docker.compose.project']
      ? `Compose: projekt ${cfg.Labels['com.docker.compose.project']}, usługa ${cfg.Labels['com.docker.compose.service']}, katalog ${cfg.Labels['com.docker.compose.project.working_dir'] || '?'}`
      : '',
    health ? `Health check: ${health.Status}, nieudane z rzędu: ${health.FailingStreak ?? 0}` : '',
    ...(health?.Log || []).slice(-3).map(
      (l) =>
        `  próba (kod ${l.ExitCode}): ${String(l.Output || '')
          .trim()
          .slice(0, 300)}`
    )
  ]
  return lines.filter(Boolean).join('\n')
}
