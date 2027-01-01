/*
 * Tests of the fork path (src/main/services/agent-fork.ts and the rules of src/shared/agent-fork.ts) with real git on
 * temporary repositories: a stand-in for the public repository of the Agent (a bare repository with `develop`), a
 * fake install and build that write the built app, a fake development build process and a fake GitHub CLI that
 * records every call. Only a folder whose package is the Agent's is taken as the source; the clone lands in the data
 * folder; a change is a worktree on `fork/<name>` made from `origin/develop`, and its branch survives a removal and is
 * picked up again. Building runs the install and the build in the worktree and records the built commit; starting
 * needs a build and the fork switch module, uses a data folder of its own under the data folder, allows one
 * development build at a time and goes back to built when the process ends; the network switch stops the clone and
 * the build. A pull request draft is made from the commits over develop, refused with uncommitted files or without a
 * commit, never touches GitHub before the person asks, pushes to the upstream when the login may push there and
 * otherwise to the login's fork (made with `gh repo fork`), and opens the draft with `gh pr create --draft`.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  FORK_MARKER,
  FORK_UPSTREAM,
  forkNameProblem,
  forkPrText,
  keepTail,
  ownerOfFork,
  type ForkState
} from '../src/shared/agent-fork'
import { createForkService, type ForkDeps, type ForkGh, type ForkRun } from '../src/main/services/agent-fork'
import { isNetworkOff, registerNetworkSwitch } from '../src/main/services/network'

const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_TERMINAL_PROMPT: '0'
}

const git = async (cwd: string, args: string[]): Promise<ForkRun> => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } })
  return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
}

const must = async (cwd: string, args: string[]): Promise<string> => {
  const r = await git(cwd, args)
  if (r.code !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

const commitFile = async (dir: string, file: string, text: string, message: string): Promise<void> => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), text)
  await must(dir, ['add', '--', file])
  await must(dir, ['commit', '-q', '-m', message])
}

interface FakeProcess {
  stopped: number
  exit: (code: number | null) => void
  output: (text: string) => void
}

let tmp = ''
let upstream = ''
let root = ''
let ghCalls: string[][] = []
let ghAnswers: Record<string, ForkRun> = {}
let launched: Array<{ electron: string; worktree: string; dataDir: string }> = []
let processes: FakeProcess[] = []
let published: ForkState[] = []
let buildSteps: string[] = []
let buildFails = false

const ok = (stdout = ''): ForkRun => ({ code: 0, stdout, stderr: '' })

const fakeGh: ForkGh = async (args) => {
  ghCalls.push(args)
  const key = args.slice(0, 2).join(' ')
  return ghAnswers[key] ?? ok()
}

function deps(over: Partial<ForkDeps> = {}): ForkDeps {
  return {
    root,
    upstreamUrl: upstream,
    git: (cwd, args) => git(cwd, args),
    build: async (worktree, step) => {
      buildSteps.push(step)
      if (buildFails && step === 'build') return { code: 1, stdout: '', stderr: 'vite: build failed' }
      if (step === 'build') {
        fs.mkdirSync(path.join(worktree, 'out', 'main'), { recursive: true })
        fs.writeFileSync(path.join(worktree, 'out', 'main', 'index.js'), '')
      }
      return ok(`${step} done`)
    },
    gh: () => fakeGh,
    credential: () => undefined,
    pushUrl: (fullName) => path.join(tmp, 'github', `${fullName.replace('/', '__')}.git`),
    electronOf: (worktree) => path.join(worktree, 'node_modules', 'electron', 'dist', 'electron'),
    launch: (opts) => {
      launched.push(opts)
      const exits: Array<(code: number | null) => void> = []
      const outputs: Array<(text: string) => void> = []
      const fake: FakeProcess = {
        stopped: 0,
        exit: (code) => exits.forEach((l) => l(code)),
        output: (text) => outputs.forEach((l) => l(text))
      }
      processes.push(fake)
      return {
        onOutput: (l) => void outputs.push(l),
        onExit: (l) => void exits.push(l),
        stop: async () => {
          fake.stopped++
          fake.exit(null)
        }
      }
    },
    publish: (state) => void published.push(state),
    ...over
  }
}

const bare = async (fullName: string): Promise<string> => {
  const dir = path.join(tmp, 'github', `${fullName.replace('/', '__')}.git`)
  fs.mkdirSync(dir, { recursive: true })
  await must(dir, ['init', '-q', '--bare'])
  return dir
}

beforeEach(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-fork-')))
  root = path.join(tmp, 'data', 'agent-fork')
  ghCalls = []
  ghAnswers = {}
  launched = []
  processes = []
  published = []
  buildSteps = []
  buildFails = false
  registerNetworkSwitch(() => false)
  const work = path.join(tmp, 'work')
  fs.mkdirSync(work, { recursive: true })
  await must(work, ['init', '-q', '-b', 'develop'])
  await commitFile(work, 'package.json', JSON.stringify({ name: 'skribly-agent', version: '1.2.0' }), 'chore: start')
  await commitFile(work, FORK_MARKER, 'export const isForkBuild = () => true\n', 'feat: the fork switch')
  upstream = await bare(FORK_UPSTREAM)
  await must(work, ['push', '-q', upstream, 'develop'])
  await must(upstream, ['symbolic-ref', 'HEAD', 'refs/heads/develop'])
})

afterEach(() => {
  registerNetworkSwitch(() => false)
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('fork rules', () => {
  it('accepts plain change names and refuses the rest', () => {
    expect(forkNameProblem('quiet-tray')).toBeUndefined()
    for (const bad of ['Quiet', 'a', '1tray', 'tray-', 'tray--icon', 'tray icon', '../x', 'x'.repeat(41)])
      expect(forkNameProblem(bad)).toBeTruthy()
  })

  it('makes the draft text from the commits, the first subject as the title', () => {
    expect(forkPrText('quiet-tray', ['feat: one'])).toEqual({
      title: 'feat: one',
      body: expect.stringContaining('`fork/quiet-tray`')
    })
    const two = forkPrText('quiet-tray', ['feat: one', 'test: two'])
    expect(two.title).toBe('feat: one')
    expect(two.body).toContain('- test: two')
    expect(forkPrText('quiet-tray', []).title).toBe('quiet-tray')
  })

  it('keeps the tail of a log and finds the fork of a login in the GitHub CLI output', () => {
    expect(keepTail(['a'], 'b\n\nc', 2)).toEqual(['b', 'c'])
    expect(ownerOfFork('✓ Created fork Someone/agent', 'someone', 'agent')).toBe('Someone/agent')
    expect(ownerOfFork('! someone/agent-1 already exists', 'someone', 'agent')).toBe('someone/agent-1')
    expect(ownerOfFork('https://github.com/someone/agent.git', 'someone', 'agent')).toBe('someone/agent')
    expect(ownerOfFork('nothing useful', 'someone', 'agent')).toBe('someone/agent')
  })
})

describe('the source', () => {
  it('takes only the top folder of a repository of the Agent', async () => {
    const service = createForkService(deps())
    const other = path.join(tmp, 'other')
    fs.mkdirSync(other)
    await must(other, ['init', '-q'])
    fs.writeFileSync(path.join(other, 'package.json'), JSON.stringify({ name: 'something-else' }))
    await expect(service.useSource(other)).rejects.toThrow(/nie jest źródłem Skribly Agent/)
    await expect(service.useSource(path.join(tmp, 'work', 'src'))).rejects.toThrow(/główny folder/)
    const state = await service.useSource(path.join(tmp, 'work'))
    expect(state.source).toEqual({ path: path.join(tmp, 'work'), cloned: false })
  })

  it('clones the public repository into the data folder, and the network switch stops it', async () => {
    registerNetworkSwitch(() => true)
    const offline = createForkService(deps())
    const refused = await offline.cloneSource().catch((e: unknown) => e)
    expect(isNetworkOff(refused)).toBe(true)
    expect(fs.existsSync(path.join(root, 'source'))).toBe(false)
    registerNetworkSwitch(() => false)
    const state = await createForkService(deps()).cloneSource()
    expect(state.source).toEqual({ path: path.join(root, 'source'), cloned: true })
    expect(fs.existsSync(path.join(root, 'source', FORK_MARKER))).toBe(true)
  })
})

const gate = () => {
  const open: Array<() => void> = []
  return { passed: new Promise<void>((resolve) => void open.push(resolve)), open: () => open[0]() }
}

describe('a change', () => {
  it('is a worktree on fork/<name> from origin/develop, and its branch outlives a removal', async () => {
    const service = createForkService(deps())
    await expect(service.create('quiet-tray')).rejects.toThrow(/źródło/)
    await service.cloneSource()
    await expect(service.create('Bad Name')).rejects.toThrow(/Nazwa zmiany/)
    const fork = await service.create('quiet-tray')
    expect(fork).toMatchObject({
      branch: 'fork/quiet-tray',
      path: path.join(root, 'worktrees', 'quiet-tray'),
      baseRef: 'origin/develop',
      phase: 'new',
      ahead: 0,
      dirty: false
    })
    expect(await must(fork.path, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('fork/quiet-tray')
    await expect(service.create('quiet-tray')).rejects.toThrow(/już istnieje/)

    await commitFile(fork.path, 'src/tray.ts', 'export const quiet = true\n', 'feat(tray): quiet icon')
    fs.writeFileSync(path.join(fork.path, 'scratch.txt'), 'draft')
    await expect(service.remove('quiet-tray')).rejects.toThrow(/niezacommitowane/)
    const after = await service.remove('quiet-tray', true)
    expect(after.forks).toEqual([])
    expect(fs.existsSync(fork.path)).toBe(false)
    const source = path.join(root, 'source')
    expect(await must(source, ['branch', '--list', 'fork/quiet-tray'])).toContain('fork/quiet-tray')

    const again = await service.create('quiet-tray')
    expect(again.ahead).toBe(1)
    expect(fs.readFileSync(path.join(again.path, 'src/tray.ts'), 'utf8')).toContain('quiet')
  })

  it('finishes a removal that git agreed to but left on disk, without emptying a linked folder', async () => {
    const shared = path.join(tmp, 'shared-modules')
    fs.mkdirSync(path.join(shared, 'electron'), { recursive: true })
    fs.writeFileSync(path.join(shared, 'electron', 'index.js'), '')
    const service = createForkService(
      deps({
        git: async (cwd, args) => {
          const r = await git(cwd, args)
          if (args[0] === 'worktree' && args[1] === 'remove' && r.code === 0) {
            const left = args.at(-1) as string
            fs.mkdirSync(path.join(left, 'out'), { recursive: true })
            fs.writeFileSync(path.join(left, 'out', 'held.js'), '')
            fs.symlinkSync(shared, path.join(left, 'node_modules'), 'junction')
          }
          return r
        }
      })
    )
    await service.cloneSource()
    const fork = await service.create('left-behind')
    const after = await service.remove('left-behind')
    expect(after.forks).toEqual([])
    expect(fs.existsSync(fork.path)).toBe(false)
    expect(fs.existsSync(path.join(shared, 'electron', 'index.js'))).toBe(true)
  })

  it('calls a change built when git answers about it only after the build has ended', async () => {
    const base = deps()
    const asked = gate()
    const late = gate()
    let slow = false
    const service = createForkService(
      deps({
        git: async (cwd, args, timeout) => {
          const waits = slow && args[0] === 'status'
          if (waits) asked.open()
          const answer = await base.git(cwd, args, timeout)
          if (waits) await late.passed
          return answer
        }
      })
    )
    await service.cloneSource()
    await service.create('quiet-tray')
    slow = true
    const early = service.state()
    await asked.passed
    slow = false
    expect((await service.build('quiet-tray')).phase).toBe('built')
    late.open()
    expect((await early).forks[0].phase).toBe('built')
  })

  it('builds with the install and the build of the source and records the built commit', async () => {
    const phases: string[] = []
    const base = deps()
    const service = createForkService(
      deps({
        build: async (worktree, step) => {
          phases.push((await service.state()).forks[0].phase)
          return base.build(worktree, step)
        }
      })
    )
    await service.cloneSource()
    const fork = await service.create('quiet-tray')
    buildFails = true
    const failed = await service.build('quiet-tray')
    expect(failed.phase).toBe('failed')
    expect(failed.error).toContain('vite: build failed')
    buildFails = false
    buildSteps = []
    const built = await service.build('quiet-tray')
    expect(buildSteps).toEqual(['install', 'build'])
    expect(built.phase).toBe('built')
    expect(built.builtHead).toBe(await must(fork.path, ['rev-parse', 'HEAD']))
    expect(built.log).toEqual(expect.arrayContaining(['$ npm ci', '$ npm run build']))
    expect(phases).toEqual(['building', 'building', 'building', 'building'])
    expect(published.length).toBeGreaterThan(0)

    registerNetworkSwitch(() => true)
    const offline = await service.build('quiet-tray')
    expect(offline.phase).toBe('failed')
    expect(buildSteps).toEqual(['install', 'build'])
  })

  it('starts one development build at a time on its own data folder and stops it', async () => {
    const service = createForkService(deps())
    await service.cloneSource()
    await service.create('quiet-tray')
    await service.create('other-change')
    await expect(service.start('quiet-tray')).rejects.toThrow(/zbuduj/)
    await service.build('quiet-tray')
    await service.build('other-change')

    const running = await service.start('quiet-tray')
    expect(running.phase).toBe('running')
    expect(launched).toEqual([
      {
        electron: path.join(root, 'worktrees', 'quiet-tray', 'node_modules', 'electron', 'dist', 'electron'),
        worktree: path.join(root, 'worktrees', 'quiet-tray'),
        dataDir: path.join(root, 'data', 'quiet-tray')
      }
    ])
    expect(fs.existsSync(path.join(root, 'data', 'quiet-tray'))).toBe(true)
    expect((await service.state()).running).toBe('quiet-tray')
    await expect(service.start('other-change')).rejects.toThrow(/Działa już/)
    await expect(service.build('quiet-tray')).rejects.toThrow(/Zatrzymaj/)
    processes[0].output('[main] ready\n')

    const stopped = await service.stop('quiet-tray')
    expect(processes[0].stopped).toBe(1)
    expect(stopped.phase).toBe('built')
    expect(stopped.log).toContain('[main] ready')
    expect((await service.state()).running).toBeUndefined()

    await service.start('other-change')
    processes[1].exit(0)
    const ended = (await service.state()).forks.find((f) => f.name === 'other-change')
    expect(ended).toMatchObject({ phase: 'built', exitCode: 0 })

    await service.start('other-change')
    await service.stopAll()
    expect(processes[2].stopped).toBe(1)
    expect(ghCalls).toEqual([])
  })

  it('ignores an entry of the store that names a folder outside its worktrees', async () => {
    const service = createForkService(deps())
    await service.cloneSource()
    await service.create('quiet-tray')
    const file = path.join(root, 'forks.json')
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    data.forks.push({ ...data.forks[0], name: 'elsewhere', path: tmp }, { ...data.forks[0], name: '../x' })
    fs.writeFileSync(file, JSON.stringify(data))
    expect((await service.state()).forks.map((f) => f.name)).toEqual(['quiet-tray'])
    await expect(service.remove('elsewhere')).rejects.toThrow(/Nie ma zmiany/)
  })

  it('never starts a worktree without the fork switch module', async () => {
    const service = createForkService(deps())
    await service.cloneSource()
    const fork = await service.create('old-base')
    fs.rmSync(path.join(fork.path, FORK_MARKER))
    await service.build('old-base')
    await expect(service.start('old-base')).rejects.toThrow(/fork-build\.ts/)
    expect(launched).toEqual([])
  })
})

async function changed(service: ReturnType<typeof createForkService>) {
  await service.cloneSource()
  return service.create('quiet-tray')
}

describe('a pull request draft', () => {
  it('is refused without a commit and with uncommitted files, before any GitHub call', async () => {
    const service = createForkService(deps())
    const fork = await changed(service)
    const empty = await service.prDraft('quiet-tray')
    expect(empty).toMatchObject({ commits: [], upstream: FORK_UPSTREAM, base: 'develop', branch: 'fork/quiet-tray' })
    await expect(service.prCreate('quiet-tray', { title: 'x', body: '' })).rejects.toThrow(/żadnego commita/)
    await commitFile(fork.path, 'a.txt', 'a', 'feat: a')
    fs.writeFileSync(path.join(fork.path, 'b.txt'), 'b')
    expect((await service.prDraft('quiet-tray')).dirty).toBe(true)
    await expect(service.prCreate('quiet-tray', { title: 'x', body: '' })).rejects.toThrow(/niezacommitowane/)
    await expect(service.prCreate('quiet-tray', { title: ' ', body: '' })).rejects.toThrow(/tytułu/)
    expect(ghCalls).toEqual([])
  })

  it('pushes to the upstream when the login may push there and opens a draft', async () => {
    const service = createForkService(deps())
    const fork = await changed(service)
    await commitFile(fork.path, 'a.txt', 'a', 'feat: a')
    await commitFile(fork.path, 'b.txt', 'b', 'test: b')
    const draft = await service.prDraft('quiet-tray')
    expect(draft.commits).toEqual(['feat: a', 'test: b'])
    ghAnswers = {
      'api user': ok('maintainer\n'),
      [`api repos/${FORK_UPSTREAM}`]: ok('true\n'),
      'pr create': ok(`https://github.com/${FORK_UPSTREAM}/pull/7\n`)
    }
    const result = await service.prCreate('quiet-tray', { title: draft.title, body: draft.body })
    expect(result).toEqual({
      url: `https://github.com/${FORK_UPSTREAM}/pull/7`,
      head: 'fork/quiet-tray',
      created: true
    })
    expect(ghCalls.map((c) => c.slice(0, 2).join(' '))).toEqual(['api user', `api repos/${FORK_UPSTREAM}`, 'pr create'])
    const create = ghCalls[2]
    expect(create).toEqual(
      expect.arrayContaining(['--draft', '--repo', FORK_UPSTREAM, '--base', 'develop', '--head=fork/quiet-tray'])
    )
    expect(create).toContain('--title=feat: a')
    expect(await must(upstream, ['rev-parse', 'refs/heads/fork/quiet-tray'])).toBe(
      await must(fork.path, ['rev-parse', 'HEAD'])
    )
    expect((await service.state()).forks[0].pr).toBe(result.url)
  })

  it('pushes to the fork of the login otherwise, making it with gh repo fork', async () => {
    const service = createForkService(deps())
    const fork = await changed(service)
    await commitFile(fork.path, 'a.txt', 'a', 'feat: a')
    const own = await bare('someone/agent')
    ghAnswers = {
      'api user': ok('someone\n'),
      [`api repos/${FORK_UPSTREAM}`]: ok('false\n'),
      'repo fork': { code: 0, stdout: '', stderr: '✓ Created fork someone/agent\n' },
      'pr create': ok(`https://github.com/${FORK_UPSTREAM}/pull/8\n`)
    }
    const result = await service.prCreate('quiet-tray', { title: 'feat: a', body: '' })
    expect(result.head).toBe('someone:fork/quiet-tray')
    expect(ghCalls.at(-1)).toContain('--head=someone:fork/quiet-tray')
    expect(ghCalls.find((c) => c[0] === 'repo')).toEqual([
      'repo',
      'fork',
      FORK_UPSTREAM,
      '--clone=false',
      '--remote=false'
    ])
    expect(await must(own, ['rev-parse', 'refs/heads/fork/quiet-tray'])).toBe(
      await must(fork.path, ['rev-parse', 'HEAD'])
    )
    expect((await git(upstream, ['rev-parse', '--verify', '--quiet', 'refs/heads/fork/quiet-tray'])).code).not.toBe(0)
  })

  it('says what is missing when the GitHub CLI is not there or not logged in', async () => {
    const fork = await changed(createForkService(deps()))
    await commitFile(fork.path, 'a.txt', 'a', 'feat: a')
    await expect(
      createForkService(deps({ gh: () => undefined })).prCreate('quiet-tray', { title: 't', body: '' })
    ).rejects.toThrow(/Brak GitHub CLI/)
    ghAnswers = { 'api user': { code: 1, stdout: '', stderr: 'not logged in' } }
    await expect(createForkService(deps()).prCreate('quiet-tray', { title: 't', body: '' })).rejects.toThrow(
      /nie jest zalogowany/
    )
  })
})
