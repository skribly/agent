/*
 * Tests archive, restore, reset and purge of a task folder against a temporary project folder; git, projects and the
 * worktree pool are cut off.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { taskLifecycle } from '../src/main/services/task-lifecycle'
import { localTasks, taskDir } from '../src/main/services/tasks'

let root = ''
vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/projects', () => ({
  getProject: () => ({ id: 'p', path: root }),
  listProjects: () => [{ id: 'p', path: root }]
}))
vi.mock('../src/main/services/git', () => ({
  excludeLocally: vi.fn<(...args: unknown[]) => unknown>(),
  git: vi.fn<(...args: unknown[]) => unknown>(),
  status: vi.fn<(...args: unknown[]) => unknown>()
}))
vi.mock('../src/main/services/pty', () => ({ createTerminal: vi.fn<(...args: unknown[]) => unknown>() }))
vi.mock('../src/main/services/worktree-pool', () => ({
  releaseTaskWorktree: vi.fn<(...args: unknown[]) => unknown>(async () => ({ released: false }))
}))

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-life-'))
  const dir = taskDir(root, 'ABC-1')
  fs.mkdirSync(path.join(dir, 'drafts'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ key: 'ABC-1', title: 'Ulubione' }))
  fs.writeFileSync(path.join(dir, 'STATE.md'), '# Stan\n\nEtap: weryfikacja\n')
  fs.writeFileSync(path.join(dir, 'SPEC.md'), 'spec')
  fs.writeFileSync(path.join(dir, 'drafts', 'comment.md'), 'x')
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

const run = (action: 'archive' | 'restore' | 'reset' | 'purge') =>
  taskLifecycle({ projectId: 'p', key: 'ABC-1', action })

describe('task lifecycle', () => {
  it('archives a task out of the list and restores it', async () => {
    await run('archive')
    expect(localTasks('p')).toHaveLength(0)
    expect(localTasks('p', true).map((t) => t.key)).toEqual(['ABC-1'])
    await run('restore')
    expect(localTasks('p').map((t) => t.key)).toEqual(['ABC-1'])
  })

  it('resets the state and keeps the notes', async () => {
    const dir = taskDir(root, 'ABC-1')
    const { writeNotes } = await import('../src/shared/task-notes')
    fs.writeFileSync(
      path.join(dir, 'STATE.md'),
      writeNotes('# Stan\n\nEtap: weryfikacja\n\n## Notatki od osoby (wiążące)\n', 'zacznij od list.ts')
    )
    await run('reset')
    const state = fs.readFileSync(path.join(dir, 'STATE.md'), 'utf8')
    expect(state).toContain('Etap: analiza')
    expect(state).toContain('zacznij od list.ts')
    expect(fs.existsSync(path.join(dir, 'SPEC.md'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'drafts'))).toBe(false)
  })

  it('purges only an archived task', async () => {
    await expect(run('purge')).rejects.toThrow('zarchiwizuj')
    await run('archive')
    await run('purge')
    expect(fs.existsSync(taskDir(root, 'ABC-1'))).toBe(false)
  })

  it('refuses an unknown task', async () => {
    await expect(taskLifecycle({ projectId: 'p', key: 'NOPE', action: 'archive' })).rejects.toThrow(
      /Nie ma takiego zadania/
    )
  })
})

describe('a planted link', () => {
  it('is never followed when the state is reset', async () => {
    const target = path.join(root, 'outside.txt')
    fs.writeFileSync(target, 'keep')
    const file = path.join(taskDir(root, 'ABC-1'), 'STATE.md')
    fs.rmSync(file)
    fs.symlinkSync(target, file)
    await expect(run('reset')).rejects.toThrow(/Odmowa/)
    expect(fs.readFileSync(target, 'utf8')).toBe('keep')
  })
})
