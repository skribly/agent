/*
 * Measures the light-app budgets of Skribly Agent (.docs/reference/budgets.md): it starts the built app (out/, from
 * `npm run build`) or a packaged one (--app) with --measure several times, each from a fresh process on an empty
 * temporary home and data folder, so the person's profile, `~/.skribly/control.json` and `skribly` command are never
 * touched and no window stays open. The profile is empty except that the first-run tour is marked done (it would
 * otherwise switch views by itself every few seconds); --first-start keeps it. src/main/services/measure.ts does the counting inside the app; this script takes
 * the median of each number over the runs and prints one JSON line. Exit 0 when the medians are within every budget
 * (first paint within 2 s of the start, under 350 MB with no agent pane, nothing polling while the window is hidden),
 * 1 otherwise. The app reads the login shell's environment beside its window (at most 5 s); the temporary home leaves
 * the shell's files out, so --own-shell gives the app a small wrapper as SHELL that starts the person's shell with their
 * own home, and the first paint is measured with that shell running. The shell only reads its files. The time the shell
 * takes on its own is printed as `shell` either way. The timer sites, page timer sites, IPC methods and hosts seen while
 * hidden are summed over all runs.
 * Usage: node scripts/measure.mjs [--runs 5] [--settle 30] [--hidden 60] [--app <executable>] [--first-start]
 *        [--own-shell] [--verbose]
 */

import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const BUDGETS = { firstPaintMs: 2000, memoryMB: 350, polling: 0 }

const HELP = `Usage: node scripts/measure.mjs [options]

Starts the built Skribly Agent with --measure several times and prints one JSON line with the medians of
the time to first paint, the memory of all processes with no agent pane open, and what runs while the
window is hidden. Exit code 0 when all three are within budget, 1 otherwise.

  --runs <n>        number of starts (default 5)
  --settle <s>      seconds after the start before memory is read (default 30)
  --hidden <s>      seconds the window stays hidden while timers and requests are counted (default 60)
  --app <path>      a packaged app's executable instead of out/ (for example
                    "/Applications/Skribly Agent.app/Contents/MacOS/Skribly Agent")
  --first-start     keep the first-run tour, which starts by itself on an empty profile and switches views
                    every few seconds (by default each run starts as a profile that has finished the tour)
  --own-shell       the app's login shell starts with your own home (through a wrapper given as SHELL), so the
                    first paint is measured while your shell files are read beside the window; macOS and Linux
  --verbose         also print every run's result to stderr
  --help            this text`

export function median(values) {
  const sorted = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).toSorted((a, b) => a - b)
  if (!sorted.length) return null
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function pollingOf(run) {
  const h = run.hidden
  return h.repeatingMainTimers + (h.rendererTimers ?? 0) + h.ipcCalls + h.networkCalls + h.controlRequests
}

export function summarize(runs, budgets = BUDGETS) {
  const firstPaintMs = median(runs.map((r) => r.firstPaintMs))
  const memoryMB = median(runs.map((r) => r.memory.totalMB))
  const polling = median(runs.map(pollingOf))
  const pass = {
    firstPaint: firstPaintMs !== null && firstPaintMs <= budgets.firstPaintMs,
    memory: memoryMB !== null && memoryMB < budgets.memoryMB,
    polling: polling !== null && polling <= budgets.polling
  }
  return {
    firstPaintMs: firstPaintMs === null ? null : Math.round(firstPaintMs),
    memoryMB,
    polling,
    hidden: {
      mainTimers: median(runs.map((r) => r.hidden.mainTimers)),
      repeatingMainTimers: median(runs.map((r) => r.hidden.repeatingMainTimers)),
      rendererTimers: median(runs.map((r) => r.hidden.rendererTimers)),
      ipcCalls: median(runs.map((r) => r.hidden.ipcCalls)),
      networkCalls: median(runs.map((r) => r.hidden.networkCalls)),
      controlRequests: median(runs.map((r) => r.hidden.controlRequests))
    },
    pass,
    withinBudget: pass.firstPaint && pass.memory && pass.polling
  }
}

export function allRuns(runs, field) {
  const sum = new Map()
  for (const run of runs)
    for (const { key, count } of run.hidden[field] ?? []) sum.set(key, (sum.get(key) ?? 0) + count)
  return [...sum.entries()].toSorted((a, b) => b[1] - a[1]).map(([key, count]) => ({ key, count }))
}

function parseArgs(argv) {
  const opts = {
    runs: 5,
    settle: 30,
    hidden: 60,
    app: undefined,
    verbose: false,
    firstStart: false,
    ownShell: false,
    help: false
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') opts.help = true
    else if (arg === '--verbose') opts.verbose = true
    else if (arg === '--first-start') opts.firstStart = true
    else if (arg === '--own-shell') opts.ownShell = true
    else if (arg === '--app') opts.app = argv[++i]
    else if (['--runs', '--settle', '--hidden'].includes(arg)) {
      const n = Number(argv[++i])
      if (!Number.isFinite(n) || n <= 0) throw new Error(`${arg} needs a positive number`)
      opts[arg.slice(2)] = n
    } else throw new Error(`unknown option ${arg} (see --help)`)
  }
  return opts
}

function read(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', timeout: 5000 }).trim()
  } catch {
    return undefined
  }
}

function machine() {
  const system =
    process.platform === 'darwin'
      ? `macOS ${read('sw_vers', ['-productVersion']) ?? os.release()}`
      : `${os.type()} ${os.release()}`
  return {
    model: (process.platform === 'darwin' ? read('sysctl', ['-n', 'hw.model']) : undefined) ?? os.cpus()[0]?.model,
    cpu: os.cpus()[0]?.model,
    cores: os.cpus().length,
    memoryGB: Math.round(os.totalmem() / 1024 ** 3),
    system,
    arch: process.arch
  }
}

function shellStartMs(home) {
  if (process.platform === 'win32') return null
  const shell = loginShell()
  const times = []
  for (let i = 0; i < 3; i++) {
    const started = performance.now()
    const r = spawnSync(shell, ['-ilc', 'true'], {
      env: { ...process.env, HOME: home, DISABLE_AUTO_UPDATE: 'true' },
      stdio: 'ignore',
      timeout: 20_000
    })
    if (r.error || r.status !== 0) return null
    times.push(performance.now() - started)
  }
  return Math.round(median(times))
}

const loginShell = () => process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
const quoted = (text) => `'${text.replaceAll("'", "'\\''")}'`

function ownShellWrapper(scratch) {
  const file = path.join(scratch, 'own-shell.sh')
  fs.writeFileSync(file, `#!/bin/sh\nHOME=${quoted(os.homedir())} exec ${quoted(loginShell())} "$@"\n`, { mode: 0o755 })
  return file
}

function launcher(opts) {
  if (opts.app) {
    if (!fs.existsSync(opts.app)) throw new Error(`no app at ${opts.app}`)
    return { command: opts.app, args: ['--measure'], kind: 'packaged' }
  }
  if (!fs.existsSync(path.join(root, 'out/main/index.js')))
    throw new Error('no build in out/: run `npm run build` first, or pass --app')
  const electron = createRequire(import.meta.url)('electron')
  return { command: electron, args: [root, '--measure'], kind: 'built (out/)' }
}

function once(target, opts) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-measure-'))
  const home = path.join(scratch, 'home')
  const data = path.join(scratch, 'data')
  const out = path.join(scratch, 'result.json')
  fs.mkdirSync(home)
  fs.mkdirSync(data)
  if (!opts.firstStart) fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ tourDone: true }))
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, '.config'),
    SKRIBLY_DATA_DIR: data,
    SKRIBLY_MEASURE_OUT: out,
    SKRIBLY_MEASURE_SETTLE: String(opts.settle),
    SKRIBLY_MEASURE_HIDDEN: String(opts.hidden),
    ...(opts.ownShell && process.platform !== 'win32' ? { SHELL: ownShellWrapper(scratch) } : {})
  }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  return new Promise((resolve, reject) => {
    const spawnedAt = Date.now()
    const child = spawn(target.command, target.args, { env, stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-4000)))
    const limit = setTimeout(() => child.kill('SIGKILL'), (opts.settle + opts.hidden + 90) * 1000)
    child.on('error', reject)
    child.on('exit', (code, signal) => {
      clearTimeout(limit)
      try {
        if (!fs.existsSync(out))
          throw new Error(`the app wrote no result (exit ${code ?? signal})${stderr ? `: ${stderr.trim()}` : ''}`)
        const result = JSON.parse(fs.readFileSync(out, 'utf8'))
        result.firstPaintMs = result.firstPaintAt ? result.firstPaintAt - spawnedAt : null
        result.readyMs = result.readyAt - spawnedAt
        resolve(result)
      } catch (error) {
        reject(error)
      } finally {
        fs.rmSync(scratch, { recursive: true, force: true })
      }
    })
  })
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    process.stdout.write(`${HELP}\n`)
    return 0
  }
  const target = launcher(opts)
  const runs = []
  for (let i = 1; i <= opts.runs; i++) {
    process.stderr.write(`measure: run ${i} of ${opts.runs} (about ${opts.settle + opts.hidden + 3} s)\n`)
    // oxlint-disable-next-line no-await-in-loop -- the starts must not overlap, or they would measure each other
    const run = await once(target, opts)
    if (opts.verbose) process.stderr.write(`${JSON.stringify(run)}\n`)
    runs.push(run)
  }
  const isolated = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-measure-shell-'))
  const shell = { ownHomeMs: shellStartMs(os.homedir()), emptyHomeMs: shellStartMs(isolated) }
  fs.rmSync(isolated, { recursive: true, force: true })
  const summary = summarize(runs)
  const line = {
    date: new Date().toISOString(),
    app: { kind: target.kind, version: runs[0].version, electron: runs[0].electron },
    machine: machine(),
    runs: runs.length,
    profile: opts.firstStart ? 'first start (tour on)' : 'empty, tour done',
    loginShell: opts.ownShell ? 'own home' : 'empty home',
    settleSeconds: opts.settle,
    hiddenSeconds: opts.hidden,
    budgets: BUDGETS,
    ...summary,
    panes: median(runs.map((r) => r.panes)),
    shell,
    timerSites: allRuns(runs, 'timerSites'),
    rendererTimerSites: allRuns(runs, 'rendererTimerSites'),
    ipcMethods: allRuns(runs, 'ipcMethods'),
    hosts: allRuns(runs, 'hosts')
  }
  process.stdout.write(`${JSON.stringify(line)}\n`)
  return summary.withinBudget ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      process.stderr.write(`measure: ${error.message}\n`)
      process.exit(1)
    }
  )
}
