/*
 * The fork path of "Extend the Agent" (.docs/adr/0005-extension-runtime-and-review.md, "Fork path"): deeper changes
 * than a plugin can make, done in the Agent's own source. The source is a clone the person points at or a clone of
 * the public repository the app makes in its data folder (`agent-fork/source`). A source must be the top folder of its
 * repository; that is checked against git's own top folder through the system's real path of both, so a Windows short
 * (8.3) name such as RUNNER~1 or another letter case still names the same folder. Removing a change is
 * `git worktree remove`; when git has agreed but left the folder behind (on Windows, a file the stopped development
 * build still held, or the junction of its node_modules), the app deletes the rest itself with removeTree, which takes
 * a symbolic link or a junction away as a link and never walks into its target (fs.rmSync on Windows follows a junction
 * and would empty the node_modules it points to). A fork is a git worktree of that source on the branch `fork/<name>`,
 * made from `develop` (the branch pull requests go to) in `agent-fork/worktrees/<name>`, an existing branch of that
 * name is picked up again. Building runs the source's own install and build (`npm ci`, `npm run build`) on the person's click; starting runs the worktree's own Electron on
 * the built app with a data folder of its own (`agent-fork/data/<name>`) and the fork switch, so the development
 * build never replaces the installed app or reaches its profile, its link handler, its local API file or its
 * `skribly` command, and it is refused when the worktree does not carry the module that honours that switch. One
 * development build runs at a time and every one stops with the app. A pull request draft is made only on the
 * person's confirmation: the GitHub CLI's login, a push of the branch to the upstream when the person may push there
 * or to their fork (made with `gh repo fork` when missing) and `gh pr create --draft`. Nothing here runs by itself.
 * The state of a change is read again after git has answered, so an answer that began before a build ended does not
 * call the finished change not built. Every effect comes in through the dependencies, so the tests run it on temporary repositories with a fake GitHub CLI
 * and a fake process.
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  FORK_BASE_BRANCH,
  FORK_MARKER,
  FORK_PACKAGE,
  FORK_UPSTREAM,
  forkBranch,
  forkNameProblem,
  forkPrText,
  keepTail,
  ownerOfFork,
  type ForkBusy,
  type ForkInfo,
  type ForkPhase,
  type ForkPrDraft,
  type ForkPrResult,
  type ForkSource,
  type ForkState
} from '@shared/agent-fork'
import { guard } from './network'

export interface ForkRun {
  code: number
  stdout: string
  stderr: string
}

export interface ForkProcess {
  onOutput(listener: (text: string) => void): void
  onExit(listener: (code: number | null) => void): void
  stop(): Promise<void>
}

export type ForkGh = (args: string[], cwd: string) => Promise<ForkRun>

export interface ForkDeps {
  root: string
  upstreamUrl: string
  git: (cwd: string, args: string[], timeoutMs?: number) => Promise<ForkRun>
  build: (worktree: string, step: 'install' | 'build') => Promise<ForkRun>
  gh: () => ForkGh | undefined
  credential: () => string | undefined
  pushUrl: (fullName: string) => string
  electronOf: (worktree: string) => string | undefined
  launch: (opts: { electron: string; worktree: string; dataDir: string }) => ForkProcess
  publish: (state: ForkState) => void
  now?: () => Date
}

interface StoredFork {
  name: string
  branch: string
  path: string
  baseRef: string
  createdAt: string
  builtAt?: string
  builtHead?: string
  pr?: string
}

interface Stored {
  version: 1
  source?: ForkSource
  forks: StoredFork[]
}

interface Live {
  phase?: ForkPhase
  busy?: ForkBusy
  log: string[]
  exitCode?: number | null
  error?: string
  process?: ForkProcess
}

const CLONE_MS = 15 * 60_000

const outputOf = (r: ForkRun): string => `${r.stdout}\n${r.stderr}`.trim()

const lastLines = (text: string, count = 6): string => text.trim().split(/\r?\n/).slice(-count).join('\n')

const realOf = (file: string): string => {
  try {
    return fs.realpathSync.native(file)
  } catch {
    return path.resolve(file)
  }
}

export function removeTree(dir: string, inside = realOf(dir)): void {
  let stat: fs.Stats
  try {
    stat = fs.lstatSync(dir)
  } catch {
    return
  }
  if (!stat.isDirectory() && !stat.isSymbolicLink()) return fs.unlinkSync(dir)
  const real = realOf(dir)
  if (stat.isSymbolicLink() || (real !== inside && !real.startsWith(inside + path.sep))) {
    try {
      fs.unlinkSync(dir)
    } catch {
      fs.rmdirSync(dir)
    }
    return
  }
  for (const name of fs.readdirSync(dir)) removeTree(path.join(dir, name), inside)
  fs.rmdirSync(dir)
}

async function removeLeftovers(dir: string, attempt = 1): Promise<void> {
  if (!fs.existsSync(dir)) return
  try {
    removeTree(dir)
  } catch (error) {
    if (attempt >= 5) throw error
    await new Promise((resolve) => setTimeout(resolve, 200 * attempt))
    return removeLeftovers(dir, attempt + 1)
  }
}

const builtApp = (worktree: string): boolean => fs.existsSync(path.join(worktree, 'out', 'main', 'index.js'))

export function readPackageName(dir: string): string | undefined {
  try {
    const name = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name
    return typeof name === 'string' ? name : undefined
  } catch {
    return undefined
  }
}

export function createForkService(deps: ForkDeps) {
  const now = deps.now ?? (() => new Date())
  const file = path.join(deps.root, 'forks.json')
  const live = new Map<string, Live>()
  let running: string | undefined

  const read = (): Stored => {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (data && data.version === 1 && Array.isArray(data.forks)) {
        const forks = (data.forks as StoredFork[]).filter(
          (f) => !forkNameProblem(f.name) && f.path === path.join(deps.root, 'worktrees', f.name)
        )
        return { ...(data as Stored), forks }
      }
    } catch {}
    return { version: 1, forks: [] }
  }

  const write = (data: Stored): void => {
    fs.mkdirSync(deps.root, { recursive: true })
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 10)}.tmp`
    try {
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' })
      fs.renameSync(tmp, file)
    } catch (error) {
      fs.rmSync(tmp, { force: true })
      throw error
    }
  }

  const liveOf = (name: string): Live => {
    let entry = live.get(name)
    if (!entry) {
      entry = { log: [] }
      live.set(name, entry)
    }
    return entry
  }

  const storedOf = (name: string): StoredFork => {
    const fork = read().forks.find((f) => f.name === name)
    if (!fork) throw new Error(`Nie ma zmiany ${name}.`)
    return fork
  }

  const update = (name: string, patch: Partial<StoredFork>): void => {
    const data = read()
    data.forks = data.forks.map((f) => (f.name === name ? { ...f, ...patch } : f))
    write(data)
  }

  const gitOut = async (cwd: string, args: string[]): Promise<string> => {
    const r = await deps.git(cwd, args)
    if (r.code !== 0) throw new Error(lastLines(outputOf(r)) || `git ${args[0]} failed`)
    return r.stdout.trim()
  }

  const gitTry = async (cwd: string, args: string[]): Promise<string | undefined> => {
    const r = await deps.git(cwd, args)
    return r.code === 0 ? r.stdout.trim() : undefined
  }

  async function info(known: StoredFork): Promise<ForkInfo> {
    let fork = known
    const entry = liveOf(fork.name)
    const missing = !fs.existsSync(fork.path)
    const head = missing ? undefined : await gitTry(fork.path, ['rev-parse', 'HEAD'])
    const status = missing ? '' : ((await gitTry(fork.path, ['status', '--porcelain'])) ?? '')
    const ahead = missing ? 0 : Number(await gitTry(fork.path, ['rev-list', '--count', `${fork.baseRef}..HEAD`])) || 0
    fork = read().forks.find((one) => one.name === known.name) ?? known
    const phase: ForkPhase =
      entry.phase ?? (fork.builtAt && !missing && builtApp(fork.path) ? 'built' : missing ? 'failed' : 'new')
    const result: ForkInfo = {
      name: fork.name,
      branch: fork.branch,
      path: fork.path,
      baseRef: fork.baseRef,
      createdAt: fork.createdAt,
      phase,
      missing,
      ahead,
      dirty: status.length > 0,
      log: entry.log
    }
    if (entry.busy) result.busy = entry.busy
    if (head) result.head = head
    if (fork.builtAt) result.builtAt = fork.builtAt
    if (fork.builtHead) result.builtHead = fork.builtHead
    if (fork.pr) result.pr = fork.pr
    if (entry.exitCode !== undefined) result.exitCode = entry.exitCode
    if (entry.error) result.error = entry.error
    return result
  }

  async function state(): Promise<ForkState> {
    const data = read()
    const result: ForkState = { forks: await Promise.all(data.forks.map(info)) }
    if (data.source) result.source = data.source
    if (running) result.running = running
    return result
  }

  const publish = (): void => {
    void state().then(deps.publish, () => undefined)
  }

  async function withBusy<T>(name: string, busy: ForkBusy, work: (entry: Live) => Promise<T>): Promise<T> {
    const entry = liveOf(name)
    if (entry.busy) throw new Error('Ta zmiana jest zajęta: poczekaj, aż skończy się poprzednia czynność.')
    entry.busy = busy
    publish()
    try {
      return await work(entry)
    } finally {
      entry.busy = undefined
      publish()
    }
  }

  async function checkSource(dir: string): Promise<string> {
    const resolved = path.resolve(dir)
    if (!fs.existsSync(resolved)) throw new Error('Ten folder nie istnieje.')
    const top = await gitTry(resolved, ['rev-parse', '--show-toplevel'])
    if (!top || fs.realpathSync.native(top) !== fs.realpathSync.native(resolved))
      throw new Error('Wskaż główny folder repozytorium git ze źródłem Skribly Agent.')
    if (readPackageName(resolved) !== FORK_PACKAGE)
      throw new Error('Ten folder nie jest źródłem Skribly Agent (package.json nie nazywa pakietu skribly-agent).')
    return resolved
  }

  async function baseOf(source: ForkSource): Promise<string> {
    if (source.cloned) {
      try {
        guard('agent-fork')
        await deps.git(source.path, ['fetch', '--quiet', 'origin', FORK_BASE_BRANCH], CLONE_MS)
      } catch {}
    }
    const refs = [`origin/${FORK_BASE_BRANCH}`, FORK_BASE_BRANCH]
    const found = await Promise.all(
      refs.map((ref) => gitTry(source.path, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]))
    )
    const ref = refs.find((_, i) => found[i])
    if (ref) return ref
    return gitOut(source.path, ['rev-parse', 'HEAD'])
  }

  return {
    state,

    async useSource(dir: string): Promise<ForkState> {
      const resolved = await checkSource(dir)
      const data = read()
      data.source = { path: resolved, cloned: path.resolve(resolved) === path.resolve(deps.root, 'source') }
      write(data)
      publish()
      return state()
    },

    async cloneSource(): Promise<ForkState> {
      const target = path.join(deps.root, 'source')
      if (!fs.existsSync(target)) {
        guard('agent-fork')
        fs.mkdirSync(deps.root, { recursive: true })
        const r = await deps.git(deps.root, ['clone', '--quiet', deps.upstreamUrl, target], CLONE_MS)
        if (r.code !== 0) {
          removeTree(target)
          throw new Error(lastLines(outputOf(r)) || 'Nie udało się sklonować źródła.')
        }
      }
      const resolved = await checkSource(target)
      const data = read()
      data.source = { path: resolved, cloned: true }
      write(data)
      publish()
      return state()
    },

    async create(name: string): Promise<ForkInfo> {
      const problem = forkNameProblem(name)
      if (problem) throw new Error(problem)
      const data = read()
      if (!data.source) throw new Error('Najpierw wskaż źródło Skribly Agent albo je sklonuj.')
      if (data.forks.some((f) => f.name === name)) throw new Error(`Zmiana ${name} już istnieje.`)
      const source = data.source
      await checkSource(source.path)
      const dir = path.join(deps.root, 'worktrees', name)
      if (fs.existsSync(dir)) throw new Error(`Folder ${dir} już istnieje. Usuń go albo wybierz inną nazwę.`)
      const branch = forkBranch(name)
      const baseRef = await baseOf(source)
      fs.mkdirSync(path.dirname(dir), { recursive: true })
      const existing = await gitTry(source.path, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])
      await gitOut(
        source.path,
        existing ? ['worktree', 'add', dir, branch] : ['worktree', 'add', '-b', branch, dir, baseRef]
      )
      const fork: StoredFork = { name, branch, path: dir, baseRef, createdAt: now().toISOString() }
      const next = read()
      next.forks.push(fork)
      write(next)
      publish()
      return info(fork)
    },

    async build(name: string): Promise<ForkInfo> {
      const fork = storedOf(name)
      if (running === name) throw new Error('Zatrzymaj wersję deweloperską, zanim zbudujesz ją od nowa.')
      return withBusy(name, 'build', async (entry) => {
        entry.phase = 'building'
        entry.error = undefined
        entry.exitCode = undefined
        entry.log = []
        publish()
        try {
          guard('agent-fork')
          const step = async (kind: 'install' | 'build', command: string): Promise<void> => {
            entry.log = keepTail(entry.log, command)
            publish()
            const r = await deps.build(fork.path, kind)
            entry.log = keepTail(entry.log, outputOf(r))
            if (r.code !== 0) throw new Error(lastLines(outputOf(r)) || `npm ${kind} failed`)
          }
          await step('install', '$ npm ci')
          await step('build', '$ npm run build')
          if (!builtApp(fork.path)) throw new Error('Budowanie skończyło się bez pliku out/main/index.js.')
          update(name, { builtAt: now().toISOString(), builtHead: await gitTry(fork.path, ['rev-parse', 'HEAD']) })
          entry.phase = undefined
        } catch (error) {
          entry.phase = 'failed'
          entry.error = (error as Error).message
        }
        return info(storedOf(name))
      })
    },

    async start(name: string): Promise<ForkInfo> {
      const fork = storedOf(name)
      return withBusy(name, 'start', async (entry) => {
        if (running) throw new Error(`Działa już wersja deweloperska zmiany ${running}. Zatrzymaj ją najpierw.`)
        if (!fork.builtAt || !builtApp(fork.path)) throw new Error('Najpierw zbuduj tę zmianę.')
        if (!fs.existsSync(path.join(fork.path, FORK_MARKER)))
          throw new Error(
            'To źródło nie obsługuje osobnej wersji deweloperskiej (brak src/main/fork-build.ts), więc mogłoby nadpisać ustawienia zainstalowanej aplikacji. Zacznij zmianę od nowszego develop.'
          )
        const electron = deps.electronOf(fork.path)
        if (!electron) throw new Error('W tej zmianie nie ma Electrona. Zbuduj ją jeszcze raz.')
        const dataDir = path.join(deps.root, 'data', name)
        fs.mkdirSync(dataDir, { recursive: true })
        const child = deps.launch({ electron, worktree: fork.path, dataDir })
        running = name
        entry.phase = 'running'
        entry.error = undefined
        entry.exitCode = undefined
        entry.process = child
        entry.log = keepTail(entry.log, `$ electron ${fork.path}`)
        child.onOutput((text) => {
          entry.log = keepTail(entry.log, text)
        })
        child.onExit((code) => {
          if (running === name) running = undefined
          entry.process = undefined
          entry.phase = undefined
          entry.exitCode = code
          entry.log = keepTail(entry.log, `exit ${code ?? 'signal'}`)
          publish()
        })
        return info(fork)
      })
    },

    async stop(name: string): Promise<ForkInfo> {
      const entry = liveOf(name)
      const child = entry.process
      if (child) {
        entry.busy = 'stop'
        publish()
        try {
          await child.stop()
        } finally {
          entry.busy = undefined
        }
      }
      return info(storedOf(name))
    },

    async stopAll(): Promise<void> {
      await Promise.all([...live.values()].map((entry) => entry.process?.stop().catch(() => undefined)))
    },

    async prDraft(name: string): Promise<ForkPrDraft> {
      const fork = storedOf(name)
      const log = await gitOut(fork.path, ['log', '--reverse', '--no-merges', '--format=%s', `${fork.baseRef}..HEAD`])
      const commits = log ? log.split('\n') : []
      const status = (await gitTry(fork.path, ['status', '--porcelain'])) ?? ''
      const text = forkPrText(name, commits)
      return {
        name,
        title: text.title,
        body: text.body,
        branch: fork.branch,
        base: FORK_BASE_BRANCH,
        upstream: FORK_UPSTREAM,
        commits,
        dirty: status.length > 0
      }
    },

    async prCreate(name: string, text: { title: string; body: string }): Promise<ForkPrResult> {
      const fork = storedOf(name)
      return withBusy(name, 'pr', async (entry) => {
        const title = text.title.trim()
        if (!title) throw new Error('Brak tytułu pull requesta.')
        if ((await gitTry(fork.path, ['status', '--porcelain'])) !== '')
          throw new Error('W tej zmianie są niezacommitowane pliki. Zrób commit, zanim powstanie szkic.')
        const ahead = Number(await gitTry(fork.path, ['rev-list', '--count', `${fork.baseRef}..HEAD`])) || 0
        if (!ahead) throw new Error('Ta zmiana nie ma jeszcze żadnego commita ponad develop.')
        const gh = deps.gh()
        if (!gh) throw new Error('Brak GitHub CLI. Zainstaluj z https://cli.github.com, potem `gh auth login`.')
        guard('agent-fork')
        const login = await gh(['api', 'user', '--jq', '.login'], fork.path)
        if (login.code !== 0 || !login.stdout.trim())
          throw new Error('GitHub CLI nie jest zalogowany. Uruchom w terminalu: gh auth login')
        const user = login.stdout.trim()
        const perm = await gh(['api', `repos/${FORK_UPSTREAM}`, '--jq', '.permissions.push'], fork.path)
        let target = FORK_UPSTREAM
        if (perm.stdout.trim() !== 'true') {
          const forked = await gh(['repo', 'fork', FORK_UPSTREAM, '--clone=false', '--remote=false'], fork.path)
          const out = outputOf(forked)
          if (forked.code !== 0 && !/already exists/i.test(out))
            throw new Error(lastLines(out) || 'Nie udało się utworzyć forka na GitHubie.')
          target = ownerOfFork(out, user, FORK_UPSTREAM.split('/')[1])
        }
        const helper = deps.credential()
        const pushed = await deps.git(
          fork.path,
          [
            ...(helper ? ['-c', 'credential.helper=', '-c', `credential.helper=${helper}`] : []),
            'push',
            deps.pushUrl(target),
            `HEAD:refs/heads/${fork.branch}`
          ],
          CLONE_MS
        )
        entry.log = keepTail(entry.log, `$ git push ${target} ${fork.branch}\n${outputOf(pushed)}`)
        if (pushed.code !== 0) throw new Error(lastLines(outputOf(pushed)) || 'Nie udało się wypchnąć gałęzi.')
        const head = target === FORK_UPSTREAM ? fork.branch : `${target.split('/')[0]}:${fork.branch}`
        const created = await gh(
          [
            'pr',
            'create',
            '--draft',
            '--repo',
            FORK_UPSTREAM,
            '--base',
            FORK_BASE_BRANCH,
            `--head=${head}`,
            `--title=${title}`,
            `--body=${text.body.trim() || title}`
          ],
          fork.path
        )
        const out = outputOf(created)
        const url = /https:\/\/\S+\/pull\/\d+/.exec(out)?.[0]
        if (!url) throw new Error(lastLines(out) || 'Nie udało się utworzyć szkicu pull requesta.')
        update(name, { pr: url })
        return { url, head, created: created.code === 0 }
      })
    },

    async remove(name: string, force = false): Promise<ForkState> {
      const fork = storedOf(name)
      const entry = liveOf(name)
      if (entry.busy) throw new Error('Ta zmiana jest zajęta: poczekaj, aż skończy się poprzednia czynność.')
      entry.busy = 'remove'
      try {
        await entry.process?.stop()
        const source = read().source
        if (source && fs.existsSync(fork.path)) {
          const r = await deps.git(source.path, ['worktree', 'remove', ...(force ? ['--force'] : []), fork.path])
          if (r.code !== 0)
            throw new Error(
              /modified|untracked|dirty/i.test(outputOf(r))
                ? 'W tej zmianie są niezacommitowane pliki. Potwierdź usunięcie razem z nimi.'
                : lastLines(outputOf(r))
            )
          await removeLeftovers(fork.path)
        }
        if (source) await deps.git(source.path, ['worktree', 'prune'])
        fs.rmSync(path.join(deps.root, 'data', name), { recursive: true, force: true })
        const data = read()
        data.forks = data.forks.filter((f) => f.name !== name)
        write(data)
        live.delete(name)
      } finally {
        entry.busy = undefined
      }
      publish()
      return state()
    }
  }
}

export type ForkService = ReturnType<typeof createForkService>
