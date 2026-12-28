/*
 * The folder of a new worktree, on a real git repository: two long branches whose names start alike get two folders,
 * and a branch that already has a worktree gets that one back.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { worktreeCreate } from '../src/main/services/worktrees'

const place = vi.hoisted(() => ({ root: '' }))

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/projects', () => ({
  getProject: () => ({ id: 'p1', name: 'demo', path: path.join(place.root, 'demo'), config: {} })
}))
vi.mock('../src/main/services/settings', () => ({
  getSettings: () => ({ worktreesDir: path.join(place.root, 'trees') })
}))

const branch = (model: string) => `feature/web-142-basket-page-sums-${model}`

beforeAll(() => {
  place.root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-tree-folder-')))
  const repo = path.join(place.root, 'demo')
  fs.mkdirSync(repo)
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' })
  git('init', '-q')
  const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false']
  git(...who, 'commit', '--allow-empty', '-qm', 'init')
})

afterAll(() => fs.rmSync(place.root, { recursive: true, force: true, maxRetries: 5 }))

it('two branches with the same first words get two folders', async () => {
  const first = await worktreeCreate({ projectId: 'p1', branch: branch('opus') })
  const second = await worktreeCreate({ projectId: 'p1', branch: branch('sonnet') })
  expect(second.path).toBe(`${first.path}-2`)
  expect([first.branch, second.branch]).toEqual([branch('opus'), branch('sonnet')])
  expect((await worktreeCreate({ projectId: 'p1', branch: branch('opus') })).path).toBe(first.path)
})
