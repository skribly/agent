/*
 * Tests that a task stage trusts the worktree in meta.json only when git lists it as a linked worktree of the project:
 * a repository can ship a meta.json that points at any folder.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registeredWorktree } from '../src/main/services/task-stage'
import { worktreeList } from '../src/main/services/worktrees'

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/projects', () => ({ getProject: vi.fn<(...args: unknown[]) => unknown>() }))
vi.mock('../src/main/services/pty', () => ({ createTerminal: vi.fn<(...args: unknown[]) => unknown>() }))
vi.mock('../src/main/services/tasks', () => ({
  prepareTask: vi.fn<(...args: unknown[]) => unknown>(),
  readTaskMeta: vi.fn<(...args: unknown[]) => unknown>(),
  safeKey: (k: string) => k,
  taskDir: vi.fn<(...args: unknown[]) => unknown>()
}))
vi.mock('../src/main/services/worktrees', () => ({ worktreeList: vi.fn<(...args: unknown[]) => unknown>() }))

let root = ''
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-wt-'))
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

const tree = (dir: string, main = false) => ({ path: dir, branch: 'b', head: '', main })

describe('registeredWorktree', () => {
  it('accepts a linked worktree that git lists', async () => {
    const wt = path.join(root, 'wt')
    fs.mkdirSync(wt)
    vi.mocked(worktreeList).mockResolvedValue([tree(path.join(root, 'main'), true), tree(wt)])
    expect(await registeredWorktree('p', wt)).toBe(wt)
  })
  it('rejects a folder that git does not list', async () => {
    const other = path.join(root, 'other')
    fs.mkdirSync(other)
    vi.mocked(worktreeList).mockResolvedValue([tree(path.join(root, 'main'), true)])
    expect(await registeredWorktree('p', other)).toBeUndefined()
  })
  it('rejects the main worktree and a missing folder', async () => {
    const main = path.join(root, 'main')
    fs.mkdirSync(main)
    vi.mocked(worktreeList).mockResolvedValue([tree(main, true)])
    expect(await registeredWorktree('p', main)).toBeUndefined()
    expect(await registeredWorktree('p', path.join(root, 'gone'))).toBeUndefined()
    expect(await registeredWorktree('p', undefined)).toBeUndefined()
  })
})
