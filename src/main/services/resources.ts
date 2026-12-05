/*
 * Reads the memory, processor share and listening ports of the process tree of every pane of the app, and the free
 * memory and swap of the machine, for the Resources view; and stops one process of a pane's tree after a check.
 *
 * It runs the operating system's own tools with fixed arguments and no shell (see src/shared/resources.ts for the
 * commands and their parsers): ps, lsof, vm_stat and sysctl on macOS, ps, ss and /proc/meminfo on Linux, one PowerShell
 * query and netstat on Windows. It is called only when the interface asks, which the view does while it is open and
 * the window is visible; nothing here runs on a timer. Ports are read only for the processes of the panes' trees.
 *
 * Stopping takes the pane id, the process id and the command line the person saw. It reads the process table again,
 * refuses a process that is not in that pane's tree any more, the pane's own process, the app itself and a process
 * id that now runs another command, and only then sends SIGTERM to that one process id. It never matches by name.
 */
import fs from 'node:fs'
import os from 'node:os'
import type { TerminalInfo } from '@shared/types'
import {
  diskLevel,
  machineLoad,
  memoryLevel,
  paneUsage,
  parseLsof,
  parseMeminfo,
  parseNetstat,
  parsePs,
  parseSs,
  parseSwapUsage,
  parseVmStat,
  parseWindows,
  stopRefusal,
  treeOf,
  type DiskInfo,
  type MachineLoad,
  type MemoryInfo,
  type ProcRow,
  type ResourcesSnapshot,
  type StopRequest,
  type SystemKind
} from '@shared/resources'
import { run } from '../env'

export interface PaneProcess {
  info: TerminalInfo
  pid: number | null
}

export interface ProcessTable {
  procs: ProcRow[]
  memory: MemoryInfo
}

const WINDOWS_QUERY = [
  '$p = Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize,CommandLine,Name;',
  '$o = Get-CimInstance Win32_OperatingSystem | Select-Object FreePhysicalMemory,TotalVisibleMemorySize;',
  '$f = @(Get-CimInstance Win32_PageFileUsage | Select-Object AllocatedBaseSize,CurrentUsage);',
  '@{ p = $p; o = $o; f = $f } | ConvertTo-Json -Compress -Depth 3'
].join(' ')

export const systemOf = (platform: NodeJS.Platform): SystemKind =>
  platform === 'darwin' ? 'macos' : platform === 'linux' ? 'linux' : platform === 'win32' ? 'windows' : 'other'

const fallbackMemory = (): MemoryInfo => ({
  total: os.totalmem(),
  available: os.freemem(),
  swapTotal: null,
  swapUsed: null
})

async function ps(args: string[]): Promise<ProcRow[]> {
  const result = await run('ps', args, { timeout: 10_000 })
  const procs = parsePs(result.stdout)
  if (!procs.length) throw new Error('Nie udało się odczytać listy procesów.')
  return procs
}

export async function readTable(platform: NodeJS.Platform = process.platform): Promise<ProcessTable> {
  if (platform === 'win32') {
    const result = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_QUERY], {
      timeout: 20_000
    })
    const parsed = parseWindows(result.stdout)
    if (!parsed.procs.length) throw new Error('Nie udało się odczytać listy procesów.')
    return { procs: parsed.procs, memory: parsed.memory || fallbackMemory() }
  }
  if (platform === 'darwin') {
    const total = os.totalmem()
    const [procs, vm, swap] = await Promise.all([
      ps(['-axo', 'pid=,ppid=,rss=,pcpu=,args=']),
      run('vm_stat', [], { timeout: 5000 }),
      run('sysctl', ['-n', 'vm.swapusage'], { timeout: 5000 })
    ])
    const swapUsage = parseSwapUsage(swap.stdout)
    return {
      procs,
      memory: {
        total,
        available: parseVmStat(vm.stdout, total),
        swapTotal: swapUsage?.total ?? null,
        swapUsed: swapUsage?.used ?? null
      }
    }
  }
  const procs = await ps(['-eo', 'pid=,ppid=,rss=,pcpu=,args='])
  let memory: MemoryInfo | null = null
  if (platform === 'linux') {
    try {
      memory = parseMeminfo(fs.readFileSync('/proc/meminfo', 'utf8'))
    } catch {}
  }
  return { procs, memory: memory || fallbackMemory() }
}

export async function readPorts(
  platform: NodeJS.Platform,
  pids: readonly number[]
): Promise<Map<number, number[]> | null> {
  if (!pids.length) return new Map()
  try {
    if (platform === 'darwin') {
      const r = await run('lsof', ['-nP', '-a', '-p', pids.join(','), '-iTCP', '-sTCP:LISTEN', '-Fpn'], {
        timeout: 10_000
      })
      return r.stdout || r.code === 0 || !r.stderr.trim() ? parseLsof(r.stdout) : null
    }
    if (platform === 'linux') {
      const r = await run('ss', ['-Hltnp'], { timeout: 10_000 })
      return r.code === 0 ? parseSs(r.stdout) : null
    }
    if (platform === 'win32') {
      const r = await run('netstat', ['-ano'], { timeout: 10_000 })
      return r.code === 0 ? parseNetstat(r.stdout) : null
    }
  } catch {}
  return null
}

export async function readDisk(folder: string = os.homedir()): Promise<DiskInfo | null> {
  try {
    const stat = await fs.promises.statfs(folder)
    return { path: folder, total: stat.blocks * stat.bsize, available: stat.bavail * stat.bsize }
  } catch {
    return null
  }
}

export async function readMemory(platform: NodeJS.Platform = process.platform): Promise<MemoryInfo> {
  try {
    if (platform === 'linux')
      return parseMeminfo(await fs.promises.readFile('/proc/meminfo', 'utf8')) || fallbackMemory()
    if (platform === 'darwin') {
      const total = os.totalmem()
      const [vm, swap] = await Promise.all([
        run('vm_stat', [], { timeout: 5000 }),
        run('sysctl', ['-n', 'vm.swapusage'], { timeout: 5000 })
      ])
      const swapUsage = parseSwapUsage(swap.stdout)
      return {
        total,
        available: parseVmStat(vm.stdout, total),
        swapTotal: swapUsage?.total ?? null,
        swapUsed: swapUsage?.used ?? null
      }
    }
  } catch {}
  return fallbackMemory()
}

export async function readMachineLoad(platform: NodeJS.Platform = process.platform): Promise<MachineLoad> {
  const [memory, disk] = await Promise.all([readMemory(platform), readDisk()])
  return machineLoad({
    cpus: os.cpus().length,
    loadAverage: platform === 'win32' ? null : os.loadavg(),
    memory,
    disk
  })
}

const known = <T>(xs: Array<T | null>): T[] => xs.filter((x): x is T => x !== null)

export async function resourcesRead(
  panes: readonly PaneProcess[],
  platform: NodeJS.Platform = process.platform,
  table?: ProcessTable
): Promise<ResourcesSnapshot> {
  const read = table || (await readTable(platform))
  const empty = new Map<number, number[]>()
  const pids = [...new Set(panes.flatMap((p) => (p.pid === null ? [] : treeOf(read.procs, p.pid).map((x) => x.pid))))]
  const [ports, disk] = await Promise.all([readPorts(platform, pids), readDisk()])
  const usage = panes
    .map((p) =>
      paneUsage(
        { id: p.info.id, title: p.info.name || p.info.title, agent: p.info.agent, kind: p.info.kind },
        p.pid,
        read.procs,
        ports || empty
      )
    )
    .toSorted((a, b) => (b.rss ?? -1) - (a.rss ?? -1))
  const rss = known(usage.map((u) => u.rss))
  const cpu = known(usage.map((u) => u.cpu))
  return {
    system: systemOf(platform),
    panes: usage,
    total: {
      rss: rss.length || !usage.length ? rss.reduce((s, v) => s + v, 0) : null,
      cpu: cpu.length || !usage.length ? cpu.reduce((s, v) => s + v, 0) : null,
      count: usage.reduce((s, u) => s + u.count, 0)
    },
    memory: read.memory,
    level: memoryLevel(read.memory),
    disk,
    diskLevel: diskLevel(disk),
    portsKnown: ports !== null,
    readAt: Date.now()
  }
}

export async function resourcesStop(
  panes: readonly PaneProcess[],
  request: StopRequest,
  deps: { read: () => Promise<ProcessTable>; kill: (pid: number) => void } = {
    read: () => readTable(),
    kill: (pid) => process.kill(pid, 'SIGTERM')
  }
): Promise<void> {
  const pane = panes.find((p) => p.info.id === request.paneId)
  if (!pane) throw new Error('Nie ma już takiego panelu.')
  if (!Number.isInteger(request.pid) || request.pid <= 0) throw new Error('Nieprawidłowy numer procesu.')
  const table = await deps.read()
  const refusal = stopRefusal(table.procs, pane.pid, request, process.pid)
  if (refusal) throw new Error(refusal)
  deps.kill(request.pid)
}
