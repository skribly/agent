/*
 * The model of the Resources view and the parsers of the operating systems' own tools, shared by the main process,
 * the demo and the tests. No logic here touches Node, so every parser is tested on recorded output.
 *
 * macOS: `ps -axo pid=,ppid=,rss=,pcpu=,args=` for processes, `lsof -nP -a -p <pids> -iTCP -sTCP:LISTEN -Fpn` for
 * listening ports, `vm_stat` (free, inactive and speculative pages count as available) and `sysctl -n vm.swapusage`.
 * Linux: the same ps columns (`ps -eo ...`), `ss -Hltnp` for ports and /proc/meminfo (MemAvailable, SwapTotal,
 * SwapFree). Windows: one PowerShell call that returns Win32_Process, Win32_OperatingSystem and Win32_PageFileUsage as
 * JSON, and `netstat -ano` for ports (a TCP line whose remote address ends in :0 is listening, so a localised state
 * word does not matter). Windows gives no processor share per process, so that number is null, never zero, and the
 * interface says so. On macOS ps reports a recent average of the processor share, on Linux the average over the
 * process's life. Memory is the resident set (RSS); memory shared between processes is counted once per process.
 *
 * A pane's tree is its own process and every descendant by parent id. A stop request is checked against a fresh table:
 * the process must still be in that pane's tree, must not be the pane's own process and must still run the command
 * the person saw.
 *
 * The disk is the one that holds the home folder, read with fs.statfs (no external command): the space a normal user
 * may still write, out of the whole volume. Below 10 GiB free it is short and below 2 GiB almost full, in bytes rather
 * than a share, because a build or a dependency install needs the same few gigabytes on any size of disk.
 * machineLoad is what an agent reads through the skribly MCP server: busy when memory or disk is short or the
 * one-minute load average is at least one and a half times the processor count (Windows has no load average, so only
 * memory and disk count there), with the reasons and one sentence of advice in English for the agent.
 */

export interface ProcRow {
  pid: number
  ppid: number
  rss: number | null
  cpu: number | null
  command: string
}

export interface ProcLine extends ProcRow {
  ports: number[]
}

export interface PaneUsage {
  id: string
  title: string
  agent?: string
  kind: string
  rootPid: number | null
  rss: number | null
  cpu: number | null
  count: number
  ports: number[]
  top: ProcLine[]
}

export interface MemoryInfo {
  total: number
  available: number | null
  swapTotal: number | null
  swapUsed: number | null
}

export type MemoryLevel = 'ok' | 'low' | 'critical' | 'unknown'

export interface DiskInfo {
  path: string
  total: number
  available: number
}

export type SystemKind = 'macos' | 'linux' | 'windows' | 'other'

export interface ResourcesSnapshot {
  system: SystemKind
  panes: PaneUsage[]
  total: { rss: number | null; cpu: number | null; count: number }
  memory: MemoryInfo
  level: MemoryLevel
  disk: DiskInfo | null
  diskLevel: MemoryLevel
  portsKnown: boolean
  readAt: number
}

export interface StopRequest {
  paneId: string
  pid: number
  command: string
}

export const TOP_PROCESSES = 8

const num = (s: string | undefined): number | null => {
  if (s === undefined || s.trim() === '') return null
  const n = Number(s.trim().replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

export function parsePs(text: string): ProcRow[] {
  const out: ProcRow[] = []
  for (const line of text.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+|-)\s+([\d.,]+|-)\s+(.*)$/.exec(line)
    if (!m) continue
    const rss = num(m[3])
    out.push({
      pid: Number(m[1]),
      ppid: Number(m[2]),
      rss: rss === null ? null : rss * 1024,
      cpu: num(m[4]),
      command: m[5].trim()
    })
  }
  return out
}

const portOf = (address: string): number | null => {
  const m = /:(\d+)$/.exec(address.trim())
  return m ? Number(m[1]) : null
}

const addPort = (map: Map<number, number[]>, pid: number, port: number | null) => {
  if (port === null || !pid) return
  const list = map.get(pid) || []
  if (!list.includes(port)) list.push(port)
  map.set(
    pid,
    list.toSorted((a, b) => a - b)
  )
}

export function parseLsof(text: string): Map<number, number[]> {
  const map = new Map<number, number[]>()
  let pid = 0
  for (const line of text.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1)) || 0
    else if (line.startsWith('n')) addPort(map, pid, portOf(line.slice(1).split('->')[0]))
  }
  return map
}

export function parseSs(text: string): Map<number, number[]> {
  const map = new Map<number, number[]>()
  for (const line of text.split('\n')) {
    const cols = line.trim().split(/\s+/)
    if (cols[0] !== 'LISTEN' || cols.length < 4) continue
    const port = portOf(cols[3])
    for (const m of line.matchAll(/pid=(\d+)/g)) addPort(map, Number(m[1]), port)
  }
  return map
}

export function parseNetstat(text: string): Map<number, number[]> {
  const map = new Map<number, number[]>()
  for (const line of text.split('\n')) {
    const cols = line.trim().split(/\s+/)
    if (cols[0] !== 'TCP' || cols.length < 5) continue
    if (!cols[2].endsWith(':0')) continue
    addPort(map, Number(cols.at(-1)), portOf(cols[1]))
  }
  return map
}

export function parseVmStat(text: string, total: number): number | null {
  const size = Number(/page size of (\d+) bytes/.exec(text)?.[1])
  if (!size) return null
  const pages = (name: string) => Number(new RegExp(`^Pages ${name}:\\s+(\\d+)`, 'm').exec(text)?.[1] ?? NaN)
  const free = pages('free')
  const inactive = pages('inactive')
  const speculative = pages('speculative')
  if (![free, inactive, speculative].every(Number.isFinite)) return null
  return Math.min(total, (free + inactive + speculative) * size)
}

const unit = (v: string, u: string) => Number(v) * ({ K: 1024, M: 1024 ** 2, G: 1024 ** 3 }[u] ?? 1)

export function parseSwapUsage(text: string): { total: number; used: number } | null {
  const total = /total = ([\d.]+)([KMG])/.exec(text)
  const used = /used = ([\d.]+)([KMG])/.exec(text)
  return total && used ? { total: unit(total[1], total[2]), used: unit(used[1], used[2]) } : null
}

export function parseMeminfo(text: string): MemoryInfo | null {
  const kb = (key: string) => {
    const v = new RegExp(`^${key}:\\s+(\\d+) kB`, 'm').exec(text)?.[1]
    return v === undefined ? null : Number(v) * 1024
  }
  const total = kb('MemTotal')
  if (total === null) return null
  const swapTotal = kb('SwapTotal')
  const swapFree = kb('SwapFree')
  return {
    total,
    available: kb('MemAvailable'),
    swapTotal,
    swapUsed: swapTotal === null || swapFree === null ? null : swapTotal - swapFree
  }
}

interface WinProc {
  ProcessId?: number
  ParentProcessId?: number
  WorkingSetSize?: number | string | null
  CommandLine?: string | null
  Name?: string | null
}

const list = <T>(v: T | T[] | null | undefined): T[] => (Array.isArray(v) ? v : v ? [v] : [])

export function parseWindows(text: string): { procs: ProcRow[]; memory: MemoryInfo | null } {
  let data: { p?: WinProc | WinProc[]; o?: Record<string, number | string>; f?: unknown } = {}
  try {
    data = JSON.parse(text.trim() || '{}')
  } catch {
    return { procs: [], memory: null }
  }
  const procs = list(data.p).flatMap((p): ProcRow[] => {
    if (typeof p.ProcessId !== 'number') return []
    const ws = num(p.WorkingSetSize === null || p.WorkingSetSize === undefined ? undefined : String(p.WorkingSetSize))
    return [
      {
        pid: p.ProcessId,
        ppid: p.ParentProcessId ?? 0,
        rss: ws,
        cpu: null,
        command: (p.CommandLine || p.Name || '').trim()
      }
    ]
  })
  const totalKb = num(String(data.o?.TotalVisibleMemorySize ?? ''))
  const freeKb = num(String(data.o?.FreePhysicalMemory ?? ''))
  const files = list(data.f as Record<string, number> | Array<Record<string, number>>)
  const memory =
    totalKb === null
      ? null
      : {
          total: totalKb * 1024,
          available: freeKb === null ? null : freeKb * 1024,
          swapTotal: files.length
            ? files.reduce((s, f) => s + (Number(f.AllocatedBaseSize) || 0), 0) * 1024 ** 2
            : null,
          swapUsed: files.length ? files.reduce((s, f) => s + (Number(f.CurrentUsage) || 0), 0) * 1024 ** 2 : null
        }
  return { procs, memory }
}

export function treeOf(procs: readonly ProcRow[], rootPid: number): ProcRow[] {
  const byParent = new Map<number, ProcRow[]>()
  for (const p of procs) byParent.set(p.ppid, [...(byParent.get(p.ppid) || []), p])
  const root = procs.find((p) => p.pid === rootPid)
  if (!root) return []
  const out: ProcRow[] = []
  const seen = new Set<number>()
  const queue = [root]
  while (queue.length) {
    const p = queue.shift() as ProcRow
    if (seen.has(p.pid)) continue
    seen.add(p.pid)
    out.push(p)
    queue.push(...(byParent.get(p.pid) || []).filter((c) => c.pid !== p.pid))
  }
  return out
}

const sumOf = (values: Array<number | null>): number | null => {
  const known = values.filter((v): v is number => v !== null)
  return known.length ? known.reduce((s, v) => s + v, 0) : null
}

export function paneUsage(
  pane: { id: string; title: string; agent?: string; kind: string },
  rootPid: number | null,
  procs: readonly ProcRow[],
  ports: Map<number, number[]>
): PaneUsage {
  const tree = rootPid === null ? [] : treeOf(procs, rootPid)
  const lines = tree.map((p) => ({ ...p, ports: ports.get(p.pid) || [] }))
  return {
    ...pane,
    rootPid,
    rss: tree.length ? sumOf(tree.map((p) => p.rss)) : null,
    cpu: tree.length ? sumOf(tree.map((p) => p.cpu)) : null,
    count: tree.length,
    ports: [...new Set(lines.flatMap((l) => l.ports))].toSorted((a, b) => a - b),
    top: lines.toSorted((a, b) => (b.rss ?? -1) - (a.rss ?? -1)).slice(0, TOP_PROCESSES)
  }
}

export function memoryLevel(memory: MemoryInfo): MemoryLevel {
  if (memory.available === null || !memory.total) return 'unknown'
  const share = memory.available / memory.total
  const swapShare = memory.swapTotal ? (memory.swapUsed ?? 0) / memory.swapTotal : 0
  if (share < 0.05 || (share < 0.1 && swapShare > 0.8)) return 'critical'
  if (share < 0.12 || memory.available < 1024 ** 3) return 'low'
  return 'ok'
}

export function diskLevel(disk: DiskInfo | null): MemoryLevel {
  if (!disk || !disk.total) return 'unknown'
  if (disk.available < 2 * 1024 ** 3) return 'critical'
  if (disk.available < 10 * 1024 ** 3) return 'low'
  return 'ok'
}

export interface MachineLoad {
  cpus: number
  loadAverage: [number, number, number] | null
  memory: { total: number; available: number | null; level: MemoryLevel }
  disk: (DiskInfo & { level: MemoryLevel }) | null
  busy: boolean
  reasons: string[]
  advice: string
}

const GIB = 1024 ** 3
const gib = (n: number): string => `${(n / GIB).toFixed(1)} GiB`

export function machineLoad(input: {
  cpus: number
  loadAverage: number[] | null
  memory: MemoryInfo
  disk: DiskInfo | null
}): MachineLoad {
  const avg = input.loadAverage
  const loadAverage: MachineLoad['loadAverage'] =
    avg && avg.length >= 3 && avg.some((n) => n > 0) ? [avg[0], avg[1], avg[2]] : null
  const memory = { total: input.memory.total, available: input.memory.available, level: memoryLevel(input.memory) }
  const disk = input.disk ? { ...input.disk, level: diskLevel(input.disk) } : null
  const reasons: string[] = []
  if (memory.level === 'low' || memory.level === 'critical')
    reasons.push(
      `free memory is ${memory.level === 'critical' ? 'almost gone' : 'short'} (${gib(memory.available ?? 0)})`
    )
  if (disk && (disk.level === 'low' || disk.level === 'critical'))
    reasons.push(`the disk is ${disk.level === 'critical' ? 'almost full' : 'short'} (${gib(disk.available)} free)`)
  const cpus = Math.max(1, input.cpus)
  if (loadAverage && loadAverage[0] >= cpus * 1.5)
    reasons.push(`the processors are busy (load ${loadAverage[0].toFixed(1)} on ${cpus})`)
  const busy = reasons.length > 0
  return {
    cpus,
    loadAverage,
    memory,
    disk,
    busy,
    reasons,
    advice: busy
      ? 'The machine is short: skip a full build or a full test run unless the task needs it, and run only the checks that touch your change.'
      : 'The machine has room: builds and test runs are fine.'
  }
}

export function stopRefusal(
  procs: readonly ProcRow[],
  rootPid: number | null,
  request: StopRequest,
  self: number
): string | null {
  if (rootPid === null) return 'Ten panel nie ma już działającego procesu.'
  if (request.pid === self) return 'To proces samej aplikacji.'
  if (request.pid === rootPid) return 'To główny proces panelu: zamknij panel zamiast go zatrzymywać.'
  const now = treeOf(procs, rootPid).find((p) => p.pid === request.pid)
  if (!now) return 'Tego procesu nie ma już w drzewie tego panelu.'
  if (now.command !== request.command) return 'Pod tym numerem działa teraz inny proces.'
  return null
}
