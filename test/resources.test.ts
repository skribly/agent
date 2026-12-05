/*
 * Tests the Resources view's service: the parser of each system on recorded output (macOS ps, lsof, vm_stat and
 * sysctl; Linux ps, ss and /proc/meminfo; Windows PowerShell JSON and netstat in a localised Windows), a missing number
 * staying null instead of zero, the process tree of a pane, the warning levels of free memory and disk space, a live read
 * of the home disk, every refusal of a stop,
 * and on macOS and Linux a live read of a real process tree started here, then a stop of one process of it.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { afterAll, describe, expect, it, vi } from 'vitest'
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
  type ProcRow
} from '@shared/resources'
import type { ProcessTable } from '../src/main/services/resources'
import { must } from './helpers/must'

vi.mock('electron', () => import('./helpers/electron'))
const { readDisk, readMachineLoad, readMemory, readTable, resourcesRead, resourcesStop } =
  await import('../src/main/services/resources')

const MAC_PS = [
  '    1     0   9504   2.8 /sbin/launchd',
  '  900     1  41200   0.0 /bin/zsh -l',
  '  901   900 512000  48.5 /Users/you/.local/bin/claude --resume 3f1c',
  '  902   901  80000   1.2 node /Users/you/p/node_modules/.bin/vite --port 5173',
  '  903   901 300000  92.0 node /Users/you/p/node_modules/.bin/vitest run',
  '  950     1  20000   0.1 /Applications/Other.app/Contents/MacOS/Other',
  ''
].join('\n')

const MAC_LSOF = ['p902', 'f21', 'n*:5173', 'f22', 'n[::1]:5173', 'p903', 'f30', 'n127.0.0.1:51204', ''].join('\n')

const MAC_VM = [
  'Mach Virtual Memory Statistics: (page size of 16384 bytes)',
  'Pages free:                                     3770.',
  'Pages active:                                 279221.',
  'Pages inactive:                               268160.',
  'Pages speculative:                              9874.',
  'Pages wired down:                             235337.',
  'Pages purgeable:                                   4.'
].join('\n')

const LINUX_PS = [
  '      1       0 12000  0.0 /sbin/init splash',
  '   2000       1  5000  0.0 bash -l',
  '   2001    2000 400000 35.7 codex --model gpt-5',
  '   2002    2001 150000  3.1 python manage.py runserver 0.0.0.0:8000',
  ''
].join('\n')

const LINUX_SS = [
  'LISTEN 0      10           0.0.0.0:8000       0.0.0.0:*    users:(("python",pid=2002,fd=4))',
  'LISTEN 0      511                *:5173             *:*    users:(("node",pid=3100,fd=21),("node",pid=3101,fd=21))',
  'LISTEN 0      4096   127.0.0.53%lo:53          0.0.0.0:*',
  ''
].join('\n')

const LINUX_MEMINFO = [
  'MemTotal:       16303428 kB',
  'MemFree:         1020340 kB',
  'MemAvailable:    6123450 kB',
  'SwapTotal:       2097148 kB',
  'SwapFree:         524288 kB',
  ''
].join('\n')

const WINDOWS_JSON = JSON.stringify({
  p: [
    { ProcessId: 4, ParentProcessId: 0, WorkingSetSize: 1_048_576, CommandLine: null, Name: 'System' },
    {
      ProcessId: 7000,
      ParentProcessId: 1,
      WorkingSetSize: 90_000_000,
      CommandLine: 'pwsh.exe -NoLogo',
      Name: 'pwsh.exe'
    },
    {
      ProcessId: 7001,
      ParentProcessId: 7000,
      WorkingSetSize: '250000000',
      CommandLine: '"C:\\Program Files\\nodejs\\node.exe" claude.js',
      Name: 'node.exe'
    },
    { ProcessId: 7002, ParentProcessId: 7001, WorkingSetSize: null, CommandLine: null, Name: 'conhost.exe' }
  ],
  o: { FreePhysicalMemory: 2_097_152, TotalVisibleMemorySize: 16_777_216 },
  f: { AllocatedBaseSize: 4096, CurrentUsage: 1024 }
})

const WINDOWS_NETSTAT = [
  '',
  'Aktywne połączenia',
  '',
  '  Protokół  Adres lokalny          Obcy adres             Stan            PID',
  '  TCP    0.0.0.0:135            0.0.0.0:0              NASŁUCHIWANIE   1100',
  '  TCP    127.0.0.1:3000         0.0.0.0:0              NASŁUCHIWANIE   7001',
  '  TCP    [::]:3000              [::]:0                 NASŁUCHIWANIE   7001',
  '  TCP    192.168.1.5:50123      140.82.112.4:443       USTANOWIONO     7001',
  '  UDP    0.0.0.0:5353           *:*                                    7001',
  ''
].join('\n')

const pane = (id: string, extra: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id,
  kind: 'claude',
  agent: 'claude',
  title: `Claude ${id}`,
  cwd: '/tmp',
  status: 'working',
  startedAt: '2026-11-11T10:00:00.000Z',
  seen: true,
  ...extra
})

describe('macOS parsers', () => {
  it('reads ps rows with memory in bytes and the full command', () => {
    const rows = parsePs(MAC_PS)
    expect(rows).toHaveLength(6)
    expect(rows[2]).toEqual({
      pid: 901,
      ppid: 900,
      rss: 512000 * 1024,
      cpu: 48.5,
      command: '/Users/you/.local/bin/claude --resume 3f1c'
    })
  })
  it('reads lsof ports per process once', () => {
    expect(parseLsof(MAC_LSOF)).toEqual(
      new Map([
        [902, [5173]],
        [903, [51204]]
      ])
    )
  })
  it('reads available memory from vm_stat and swap from sysctl', () => {
    expect(parseVmStat(MAC_VM, 32 * 1024 ** 3)).toBe((3770 + 268160 + 9874) * 16384)
    expect(parseVmStat('nothing', 1)).toBeNull()
    expect(parseSwapUsage('total = 15360.00M  used = 14206.94M  free = 1153.06M  (encrypted)')).toEqual({
      total: 15360 * 1024 ** 2,
      used: 14206.94 * 1024 ** 2
    })
  })
})

describe('Linux parsers', () => {
  it('reads ps, ss and /proc/meminfo', () => {
    expect(parsePs(LINUX_PS).map((r) => [r.pid, r.ppid, r.cpu])).toEqual([
      [1, 0, 0],
      [2000, 1, 0],
      [2001, 2000, 35.7],
      [2002, 2001, 3.1]
    ])
    expect(parseSs(LINUX_SS)).toEqual(
      new Map([
        [2002, [8000]],
        [3100, [5173]],
        [3101, [5173]]
      ])
    )
    expect(parseMeminfo(LINUX_MEMINFO)).toEqual({
      total: 16303428 * 1024,
      available: 6123450 * 1024,
      swapTotal: 2097148 * 1024,
      swapUsed: (2097148 - 524288) * 1024
    })
  })
  it('keeps a missing MemAvailable as null', () => {
    expect(parseMeminfo('MemTotal: 1000 kB\n')?.available).toBeNull()
  })
})

describe('Windows parsers', () => {
  it('reads processes with no processor number and memory from the OS and page file', () => {
    const { procs, memory } = parseWindows(WINDOWS_JSON)
    expect(procs.map((p) => [p.pid, p.ppid, p.rss, p.cpu, p.command])).toEqual([
      [4, 0, 1_048_576, null, 'System'],
      [7000, 1, 90_000_000, null, 'pwsh.exe -NoLogo'],
      [7001, 7000, 250_000_000, null, '"C:\\Program Files\\nodejs\\node.exe" claude.js'],
      [7002, 7001, null, null, 'conhost.exe']
    ])
    expect(memory).toEqual({
      total: 16 * 1024 ** 3,
      available: 2 * 1024 ** 3,
      swapTotal: 4 * 1024 ** 3,
      swapUsed: 1024 ** 3
    })
    expect(parseWindows('not json')).toEqual({ procs: [], memory: null })
  })
  it('reads listening TCP ports from netstat whatever the language of the state word', () => {
    expect(parseNetstat(WINDOWS_NETSTAT)).toEqual(
      new Map([
        [1100, [135]],
        [7001, [3000]]
      ])
    )
  })
})

describe('pane trees', () => {
  const procs = parsePs(MAC_PS)
  it('takes the pane process and every descendant, nothing else', () => {
    expect(treeOf(procs, 900).map((p) => p.pid)).toEqual([900, 901, 902, 903])
    expect(treeOf(procs, 4242)).toEqual([])
  })
  it('sums the tree, lists the largest first and gathers ports', () => {
    const u = paneUsage({ id: 't', title: 'T', kind: 'claude' }, 900, procs, parseLsof(MAC_LSOF))
    expect(u.count).toBe(4)
    expect(u.rss).toBe((41200 + 512000 + 80000 + 300000) * 1024)
    expect(u.cpu).toBeCloseTo(141.7)
    expect(u.ports).toEqual([5173, 51204])
    expect(u.top.map((p) => p.pid)).toEqual([901, 903, 902, 900])
  })
  it('gives null, not zero, when the system has no number', () => {
    const win = parseWindows(WINDOWS_JSON).procs
    const u = paneUsage({ id: 't', title: 'T', kind: 'shell' }, 7000, win, new Map())
    expect(u.cpu).toBeNull()
    expect(u.rss).toBe(340_000_000)
    expect(paneUsage({ id: 'x', title: 'X', kind: 'shell' }, null, win, new Map())).toMatchObject({
      rss: null,
      cpu: null,
      count: 0
    })
  })
})

describe('memory level', () => {
  const g = 1024 ** 3
  it('warns when free memory is short', () => {
    expect(memoryLevel({ total: 16 * g, available: 8 * g, swapTotal: null, swapUsed: null })).toBe('ok')
    expect(memoryLevel({ total: 16 * g, available: 1.5 * g, swapTotal: null, swapUsed: null })).toBe('low')
    expect(memoryLevel({ total: 64 * g, available: 0.9 * g, swapTotal: null, swapUsed: null })).toBe('critical')
    expect(memoryLevel({ total: 16 * g, available: 1.2 * g, swapTotal: 4 * g, swapUsed: 3.5 * g })).toBe('critical')
    expect(memoryLevel({ total: 16 * g, available: null, swapTotal: null, swapUsed: null })).toBe('unknown')
  })
})

describe('disk level', () => {
  const g = 1024 ** 3
  it('warns below 10 GiB free and calls 2 GiB almost full, on any size of disk', () => {
    expect(diskLevel({ path: '/', total: 500 * g, available: 120 * g })).toBe('ok')
    expect(diskLevel({ path: '/', total: 4000 * g, available: 9 * g })).toBe('low')
    expect(diskLevel({ path: '/', total: 64 * g, available: 1.5 * g })).toBe('critical')
    expect(diskLevel(null)).toBe('unknown')
    expect(diskLevel({ path: '/', total: 0, available: 0 })).toBe('unknown')
  })

  it('reads the free space of a real folder and gives null for a missing one', async () => {
    const disk = await readDisk(process.cwd())
    expect(disk?.total).toBeGreaterThan(0)
    expect(disk?.available).toBeGreaterThanOrEqual(0)
    expect(disk && disk.available <= disk.total).toBe(true)
    expect(await readDisk('/no/such/folder/here')).toBeNull()
  })
})

describe('machine load', () => {
  const g = 1024 ** 3
  const roomy = { total: 32 * g, available: 20 * g, swapTotal: null, swapUsed: null }
  const disk = { path: '/home/you', total: 500 * g, available: 200 * g }
  it('is not busy with room in memory, on the disk and on the processors', () => {
    const load = machineLoad({ cpus: 8, loadAverage: [2, 2, 2], memory: roomy, disk })
    expect(load).toMatchObject({ busy: false, reasons: [], loadAverage: [2, 2, 2] })
    expect(load.disk?.level).toBe('ok')
  })

  it('is busy, with each reason, when memory or disk is short or the processors are overloaded', () => {
    const load = machineLoad({
      cpus: 4,
      loadAverage: [7, 5, 3],
      memory: { ...roomy, available: 0.8 * g },
      disk: { ...disk, available: 1 * g }
    })
    expect(load.busy).toBe(true)
    expect(load.reasons).toHaveLength(3)
    expect(load.reasons.join(' ')).toMatch(/memory .*disk .*processors/)
    expect(load.advice).toMatch(/skip a full build/)
  })

  it('reads the memory without listing processes, and a whole reading of this machine', async () => {
    const memory = await readMemory(process.platform)
    expect(memory.total).toBeGreaterThan(0)
    expect((await readMemory('win32')).available).toBeGreaterThan(0)
    const load = await readMachineLoad()
    expect(load.cpus).toBeGreaterThan(0)
    expect(typeof load.busy).toBe('boolean')
  })

  it('leaves the load out where the system has none (Windows) and the disk out when it was not read', () => {
    const load = machineLoad({ cpus: 0, loadAverage: [0, 0, 0], memory: roomy, disk: null })
    expect(load).toMatchObject({ cpus: 1, loadAverage: null, disk: null, busy: false })
  })
})

describe('stop checks', () => {
  const procs: ProcRow[] = parsePs(MAC_PS)
  const vitest = 'node /Users/you/p/node_modules/.bin/vitest run'
  it('refuses everything that is not one process of that pane tree with the same command', () => {
    expect(stopRefusal(procs, 900, { paneId: 't', pid: 903, command: vitest }, 1)).toBeNull()
    expect(stopRefusal(procs, 900, { paneId: 't', pid: 950, command: procs[5].command }, 1)).toMatch(/nie ma już/)
    expect(stopRefusal(procs, 900, { paneId: 't', pid: 900, command: '/bin/zsh -l' }, 1)).toMatch(/zamknij panel/)
    expect(stopRefusal(procs, 900, { paneId: 't', pid: 903, command: 'node other.js' }, 1)).toMatch(/inny proces/)
    expect(stopRefusal(procs, 900, { paneId: 't', pid: 903, command: vitest }, 903)).toMatch(/samej aplikacji/)
    expect(stopRefusal(procs, null, { paneId: 't', pid: 903, command: vitest }, 1)).toMatch(/nie ma już działającego/)
  })

  it('reads the table again and kills only after the check', async () => {
    const kill = vi.fn<(pid: number) => void>()
    const read = vi.fn<() => Promise<ProcessTable>>(async () => ({
      procs,
      memory: { total: 1, available: 1, swapTotal: null, swapUsed: null }
    }))
    const panes = [{ info: pane('t'), pid: 900 }]
    await resourcesStop(panes, { paneId: 't', pid: 903, command: vitest }, { read, kill })
    expect(read).toHaveBeenCalledTimes(1)
    expect(kill).toHaveBeenCalledWith(903)
    await expect(resourcesStop(panes, { paneId: 't', pid: 950, command: 'x' }, { read, kill })).rejects.toThrow(
      /nie ma już w drzewie/
    )
    await expect(resourcesStop(panes, { paneId: 'nope', pid: 903, command: vitest }, { read, kill })).rejects.toThrow(
      /Nie ma już takiego panelu/
    )
    await expect(resourcesStop(panes, { paneId: 't', pid: -1, command: vitest }, { read, kill })).rejects.toThrow(
      /Nieprawidłowy/
    )
    expect(kill).toHaveBeenCalledTimes(1)
  })
})

describe('snapshot totals', () => {
  const memory = { total: 16 * 1024 ** 3, available: 8 * 1024 ** 3, swapTotal: null, swapUsed: null }
  it('says zero with no pane and no data when the system gives none', async () => {
    const none = await resourcesRead([], 'win32', { procs: [], memory })
    expect(none.total).toEqual({ rss: 0, cpu: 0, count: 0 })
    const win = parseWindows(WINDOWS_JSON).procs
    const snap = await resourcesRead([{ info: pane('w', { status: 'exited' }), pid: 7000 }], 'aix', {
      procs: win,
      memory
    })
    expect(snap.system).toBe('other')
    expect(snap.total).toEqual({ rss: 340_000_000, cpu: null, count: 3 })
    expect(snap.portsKnown).toBe(false)
  })
})

const unix = process.platform === 'darwin' || process.platform === 'linux'

describe.runIf(unix)('live process tree', () => {
  const started: ChildProcess[] = []
  afterAll(() => {
    for (const c of started) c.kill('SIGKILL')
  })

  it('reads a real tree and stops one process of it', async () => {
    const script =
      "const { spawn } = require('node:child_process');" +
      "const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });" +
      'console.log(c.pid); setInterval(() => {}, 1000)'
    const root = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'] })
    started.push(root)
    const childPid = await new Promise<number>((resolve) =>
      root.stdout?.once('data', (d) => resolve(Number(String(d))))
    )
    const rootPid = must(root.pid)
    const panes = [{ info: pane('live'), pid: rootPid }]

    const snap = await resourcesRead(panes)
    const usage = must(snap.panes[0])
    expect(usage.count).toBe(2)
    expect(usage.top.map((p) => p.pid).toSorted()).toEqual([rootPid, childPid].toSorted())
    expect(must(usage.rss)).toBeGreaterThan(1024 * 1024)
    expect(snap.memory.total).toBeGreaterThan(0)
    expect(snap.memory.available).not.toBeNull()

    const line = must(usage.top.find((p) => p.pid === childPid))
    await expect(resourcesStop(panes, { paneId: 'live', pid: rootPid, command: 'x' })).rejects.toThrow(/zamknij panel/)
    await resourcesStop(panes, { paneId: 'live', pid: childPid, command: line.command })
    const gone = async (tries: number): Promise<boolean> => {
      const t = await readTable()
      if (!t.procs.some((p) => p.pid === childPid)) return true
      if (!tries) return false
      await new Promise((r) => setTimeout(r, 200))
      return gone(tries - 1)
    }
    expect(await gone(20)).toBe(true)
    expect((await readTable()).procs.some((p) => p.pid === rootPid)).toBe(true)
  })
})
