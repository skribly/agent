/*
 * Demo data of the Resources view: every demo pane gets a believable process tree (the shell, the agent, a dev server,
 * a test runner, a headless browser) whose processor share moves a little on every read, so the refresh is visible.
 * Stopping a process applies the same shared check as the main process and takes it out of the tree. Flags:
 * `?demo=resources-empty` (no pane), `resources-error` (the read fails), `resources-low` (free memory and disk space
 * are short) and `resources-windows` (no processor numbers, as on Windows).
 */

import type { Api, TerminalInfo } from '@shared/types'
import {
  diskLevel,
  memoryLevel,
  paneUsage,
  stopRefusal,
  type DiskInfo,
  type MemoryInfo,
  type ProcRow
} from '@shared/resources'

type ResourcesApi = Pick<Api, 'resourcesRead' | 'resourcesStop'>

interface Context {
  panes: () => TerminalInfo[]
  has: (flag: string) => boolean
}

const MB = 1024 * 1024
const GB = 1024 * MB
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

type Shape = Array<[name: string, parent: number, mb: number, cpu: number, port?: number]>

const AGENT_TREE: Record<string, Shape> = {
  claude: [
    ['/bin/zsh -l', -1, 6, 0],
    ['claude --resume 3f1c2a', 0, 410, 18],
    ['node ~/.npm/_npx/mcp/node_modules/.bin/chrome-devtools-mcp', 1, 96, 0.4],
    [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --headless --remote-debugging-port=9333',
      2,
      640,
      6,
      9333
    ],
    ['node node_modules/.bin/vitest run --maxWorkers=4', 1, 820, 74]
  ],
  codex: [
    ['/bin/zsh -l', -1, 6, 0],
    ['codex --model gpt-5.1-codex', 0, 220, 9],
    ['python manage.py test departures', 1, 310, 41]
  ],
  gemini: [
    ['/bin/zsh -l', -1, 6, 0],
    ['node /opt/homebrew/bin/gemini', 0, 260, 3],
    ['php artisan test --parallel', 1, 180, 22]
  ],
  shell: [
    ['/bin/zsh -l', -1, 6, 0],
    ['npm run dev', 0, 58, 0.1],
    ['node node_modules/.bin/vite --port 5173', 1, 230, 2.5, 5173],
    ['node_modules/@esbuild/darwin-arm64/bin/esbuild --service=0.25.0 --ping', 2, 34, 0.2]
  ]
}

const stopped = new Set<number>()
let reads = 0

function tables(panes: TerminalInfo[], windows: boolean) {
  const procs: ProcRow[] = []
  const ports = new Map<number, number[]>()
  const roots = new Map<string, number>()
  panes.forEach((t, i) => {
    const shape = AGENT_TREE[t.kind] || AGENT_TREE.shell
    const base = 40_100 + i * 100
    roots.set(t.id, base)
    const second = t.id === 'demo-reviewer' ? 0.6 : 1
    shape.forEach(([command, parent, mb, cpu, port], k) => {
      const pid = base + k
      if (stopped.has(pid)) return
      const wobble = 1 + 0.25 * Math.sin(reads * 0.9 + k + i)
      procs.push({
        pid,
        ppid: parent < 0 ? 1 : base + parent,
        rss: Math.round(mb * second * MB),
        cpu: windows ? null : Math.round(cpu * second * wobble * 10) / 10,
        command
      })
      if (port) ports.set(pid, [port])
    })
  })
  return { procs, ports, roots }
}

export function createResourcesMockApi(ctx: Context): ResourcesApi {
  const live = () => ctx.panes().filter((t) => t.status !== 'exited')
  return {
    async resourcesRead() {
      await wait(180)
      if (ctx.has('resources-error')) throw new Error('ps: nie udało się odczytać listy procesów (demo).')
      reads++
      const panes = ctx.has('resources-empty') ? [] : live()
      const windows = ctx.has('resources-windows')
      const { procs, ports, roots } = tables(panes, windows)
      const usage = panes
        .map((t) =>
          paneUsage(
            { id: t.id, title: t.name || t.title, agent: t.agent, kind: t.kind },
            roots.get(t.id) ?? null,
            procs,
            ports
          )
        )
        .toSorted((a, b) => (b.rss ?? -1) - (a.rss ?? -1))
      const rss = usage.reduce((s, u) => s + (u.rss ?? 0), 0)
      const memory: MemoryInfo = ctx.has('resources-low')
        ? { total: 16 * GB, available: 0.7 * GB, swapTotal: 8 * GB, swapUsed: 7.1 * GB }
        : { total: 32 * GB, available: 11.4 * GB, swapTotal: 4 * GB, swapUsed: 0.6 * GB }
      const disk: DiskInfo = {
        path: '~',
        total: 500 * GB,
        available: ctx.has('resources-low') ? 6.2 * GB : 182 * GB
      }
      return clone({
        system: windows ? 'windows' : 'macos',
        panes: usage,
        total: {
          rss,
          cpu: windows ? null : usage.reduce((s, u) => s + (u.cpu ?? 0), 0),
          count: usage.reduce((s, u) => s + u.count, 0)
        },
        memory,
        level: memoryLevel(memory),
        disk,
        diskLevel: diskLevel(disk),
        portsKnown: true,
        readAt: Date.now()
      })
    },
    async resourcesStop(request) {
      await wait(250)
      const panes = live()
      const pane = panes.find((t) => t.id === request.paneId)
      if (!pane) throw new Error('Nie ma już takiego panelu.')
      const { procs, roots } = tables(panes, false)
      const refusal = stopRefusal(procs, roots.get(pane.id) ?? null, request, 1)
      if (refusal) throw new Error(refusal)
      stopped.add(request.pid)
    }
  }
}
