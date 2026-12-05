/*
 * Tests of the pool of prepared worktrees on a real temporary git repository: a new branch gets a pool worktree, a
 * released one goes back to the pool without a branch and is reused, a dirty one cannot be released, free ones are
 * removed, local files are copied without overwriting, and the setup command reruns only when a lockfile changes.
 * The pure rules of busy detection and path checks are tested with it.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { busyBy, cleanCopyList, cleanSetup, nextPoolName, pickFreeWorktree } from '../src/shared/worktree-pool'

vi.mock('electron', () => import('./helpers/electron'))

const state = vi.hoisted(() => ({
  root: '',
  repo: '',
  metas: {} as Record<string, { worktree?: string }>,
  config: {} as Record<string, unknown>
}))

vi.mock('../src/main/services/projects', () => ({
  getProject: () => ({ id: 'p', name: 'repo', path: state.repo, config: state.config })
}))
vi.mock('../src/main/services/settings', () => ({ getSettings: () => ({ worktreesDir: state.root }) }))
vi.mock('../src/main/services/tasks', () => ({
  slug: (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  taskDir: (_p: string, key: string) => key,
  localTasks: () => Object.keys(state.metas).map((key) => ({ key, dir: key, stage: 'analiza', title: key })),
  readTaskMeta: (dir: string) => state.metas[dir],
  writeTaskMeta: (dir: string, patch: { worktree?: string }) => {
    state.metas[dir] = { ...state.metas[dir], ...patch }
    return state.metas[dir]
  }
}))

import {
  acquireWorktree,
  prepareWorktree,
  releaseTaskWorktree,
  worktreePool,
  worktreePoolClean
} from '../src/main/services/worktree-pool'

const sh = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' })

const tree = (p: string, branch = '(odłączony HEAD)') => ({ path: p, head: '', branch, main: false })

describe('busyBy', () => {
  const tasks = [
    { key: 'A-1', title: 'a', branch: 'feature/a', stage: 'implementacja' },
    { key: 'B-2', title: 'b', branch: 'feature/b', stage: 'gotowe' }
  ]
  it('is busy when another task in progress holds the checked out branch', () => {
    expect(busyBy({ branch: 'feature/a', dirty: false, selfKey: 'C-3', tasks })?.key).toBe('A-1')
    expect(busyBy({ branch: 'feature/a', dirty: false, selfKey: 'A-1', tasks })).toBeUndefined()
  })
  it('a finished task holds the folder only while it has uncommitted changes', () => {
    expect(busyBy({ branch: 'feature/b', dirty: false, selfKey: 'C-3', tasks })).toBeUndefined()
    expect(busyBy({ branch: 'feature/b', dirty: true, selfKey: 'C-3', tasks })?.key).toBe('B-2')
    expect(busyBy({ branch: '', dirty: true, selfKey: 'C-3', tasks })).toBeUndefined()
  })
})

describe('copy list and setup command', () => {
  it('keeps plain relative paths only', () => {
    expect(cleanCopyList('.env, apps/web/.env.local\n../secret, /etc/passwd, *.env, a//b')).toEqual([
      '.env',
      'apps/web/.env.local'
    ])
    expect(cleanSetup('  npm ci ')).toBe('npm ci')
    expect(cleanSetup('a\nb')).toBeUndefined()
    expect(cleanSetup('x'.repeat(301))).toBeUndefined()
  })
  it('names pool folders after the taken ones', () => {
    expect(nextPoolName(['/w/r/pool-1', '/w/r/other', '/w/r/pool-2'])).toBe('pool-3')
  })
  it('picks a free tree only under the root, detached, clean and unused', () => {
    const all = [tree('/w/r/pool-1', 'feat'), tree('/elsewhere/x'), tree('/w/r/pool-2'), tree('/w/r/pool-3')]
    const clean = new Set(['/w/r/pool-2', '/w/r/pool-3', '/elsewhere/x'])
    expect(pickFreeWorktree(all, { root: '/w', used: new Set(['/w/r/pool-2']), clean })?.path).toBe('/w/r/pool-3')
  })
})

describe('the pool on a real repository', () => {
  beforeEach(() => {
    state.root = fs.mkdtempSync(path.join(os.tmpdir(), 'pool-wt-'))
    state.repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pool-repo-'))
    state.metas = {}
    state.config = {}
    sh(state.repo, 'init', '-q', '-b', 'main')
    fs.writeFileSync(path.join(state.repo, 'a.txt'), 'a')
    sh(state.repo, 'add', 'a.txt')
    sh(state.repo, 'commit', '-q', '-m', 'init')
  })
  afterEach(() => {
    fs.rmSync(state.root, { recursive: true, force: true })
    fs.rmSync(state.repo, { recursive: true, force: true })
  })

  it('creates a pool worktree, takes it back at release and reuses it', async () => {
    const first = await acquireWorktree({ projectId: 'p', branch: 'feature/one', base: 'main' })
    expect(path.basename(first.path)).toBe('pool-1')
    expect(sh(first.path, 'branch', '--show-current').trim()).toBe('feature/one')
    state.metas.ONE = { worktree: first.path }
    expect(await worktreePool('p')).toEqual({ free: 0, used: 1 })

    expect(await releaseTaskWorktree('p', 'ONE')).toEqual({ released: true })
    expect(state.metas.ONE.worktree).toBeUndefined()
    expect(await worktreePool('p')).toEqual({ free: 1, used: 0 })

    const second = await acquireWorktree({ projectId: 'p', branch: 'feature/two', base: 'main' })
    expect(fs.realpathSync(second.path)).toBe(fs.realpathSync(first.path))
    expect(sh(second.path, 'branch', '--show-current').trim()).toBe('feature/two')
  })

  it('refuses to release a worktree with unsaved changes', async () => {
    const wt = await acquireWorktree({ projectId: 'p', branch: 'feature/dirty', base: 'main' })
    state.metas.D = { worktree: wt.path }
    fs.writeFileSync(path.join(wt.path, 'new.txt'), 'x')
    const result = await releaseTaskWorktree('p', 'D')
    expect(result.released).toBe(false)
    expect(sh(wt.path, 'branch', '--show-current').trim()).toBe('feature/dirty')
  })

  it('removes only free worktrees', async () => {
    const keep = await acquireWorktree({ projectId: 'p', branch: 'feature/keep', base: 'main' })
    state.metas.K = { worktree: keep.path }
    const gone = await acquireWorktree({ projectId: 'p', branch: 'feature/gone', base: 'main' })
    state.metas.G = { worktree: gone.path }
    await releaseTaskWorktree('p', 'G')
    const result = await worktreePoolClean('p')
    expect(result.removed).toBe(1)
    expect(fs.existsSync(gone.path)).toBe(false)
    expect(fs.existsSync(keep.path)).toBe(true)
  })

  it('copies local files without overwriting and reruns setup only when a lockfile changes', async () => {
    fs.writeFileSync(path.join(state.repo, '.env'), 'SECRET=1')
    state.config = { worktreeCopy: ['.env', '../outside'], worktreeSetup: 'echo run >> setup.log' }
    const wt = await acquireWorktree({ projectId: 'p', branch: 'feature/setup', base: 'main' })
    const project = { id: 'p', path: state.repo, config: state.config } as never
    fs.writeFileSync(path.join(wt.path, 'package-lock.json'), '{"a":1}')
    expect(await prepareWorktree(project, wt.path, true)).toBe('ran')
    expect(fs.readFileSync(path.join(wt.path, '.env'), 'utf8')).toBe('SECRET=1')
    fs.writeFileSync(path.join(wt.path, '.env'), 'EDITED')
    expect(await prepareWorktree(project, wt.path, true)).toBe('unchanged')
    expect(fs.readFileSync(path.join(wt.path, '.env'), 'utf8')).toBe('EDITED')
    fs.writeFileSync(path.join(wt.path, 'package-lock.json'), '{"a":2}')
    expect(await prepareWorktree(project, wt.path, true)).toBe('ran')
    expect(fs.readFileSync(path.join(wt.path, 'setup.log'), 'utf8').trim().split('\n')).toHaveLength(2)
  })

  it('reports a failing setup without throwing', async () => {
    state.config = { worktreeSetup: 'echo boom >&2; exit 3' }
    const wt = await acquireWorktree({ projectId: 'p', branch: 'feature/fail', base: 'main' })
    const result = await prepareWorktree({ id: 'p', path: state.repo, config: state.config } as never, wt.path, true)
    expect(result).toMatch(/^failed: .*boom/)
  })
})
