/*
 * Tests the stage that is set from a merge: the pure rewrite of STATE.md, and on a real temporary git repository a
 * merged branch, a branch still at the base tip and an unmerged branch.
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { markMerged } from '../src/shared/task-merged'
import { syncMergedTasks } from '../src/main/services/task-merged'

vi.mock('electron', () => import('./helpers/electron'))

const state = vi.hoisted(() => ({ repo: '' }))
vi.mock('../src/main/services/projects', () => ({
  listProjects: () => [{ id: 'p', path: state.repo, config: { baseBranch: 'main' } }]
}))
vi.mock('../src/main/services/tasks', () => ({
  localTasks: () =>
    ['done', 'fresh', 'open'].map((key) => ({
      key,
      branch: `feat/${key}`,
      stage: 'implementacja',
      dir: path.join(state.repo, '.skribly', 'tasks', key)
    }))
}))

const git = (...args: string[]) => execFileSync('git', args, { cwd: state.repo, stdio: 'pipe' }).toString()

beforeEach(() => {
  state.repo = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-merged-'))
  git('init', '-q')
  git('symbolic-ref', 'HEAD', 'refs/heads/main')
  git('config', 'user.email', 'a@b.c')
  git('config', 'user.name', 'a')
  git('commit', '-q', '--allow-empty', '-m', 'root')
  for (const key of ['done', 'fresh', 'open']) {
    const dir = path.join(state.repo, '.skribly', 'tasks', key)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'STATE.md'), 'Etap: implementacja\nNastępny krok: x\n')
  }
  git('branch', 'feat/fresh')
  git('switch', '-q', '-c', 'feat/done')
  git('commit', '-q', '--allow-empty', '-m', 'work')
  git('switch', '-q', 'main')
  git('merge', '-q', '--no-ff', '-m', 'merge', 'feat/done')
  git('switch', '-q', '-c', 'feat/open')
  git('commit', '-q', '--allow-empty', '-m', 'wip')
  git('switch', '-q', 'main')
})
afterEach(() => fs.rmSync(state.repo, { recursive: true, force: true }))

describe('markMerged', () => {
  it('sets the stage and the next step and keeps the rest', () => {
    const out = markMerged('# Stan\n\nEtap: implementacja\nNastępny krok: x\nRozmiar: mały\n')
    expect(out).toContain('Etap: gotowe')
    expect(out).toContain('Rozmiar: mały')
    expect(out).not.toContain('Następny krok: x')
  })
  it('adds the fields when the file has none', () => {
    expect(markMerged('# Stan\n')).toContain('Etap: gotowe')
  })
})

const stage = (key: string) =>
  fs.readFileSync(path.join(state.repo, '.skribly', 'tasks', key, 'STATE.md'), 'utf8').split('\n')[0]

describe('syncMergedTasks', () => {
  it('marks only the task whose own branch was merged', async () => {
    expect(await syncMergedTasks()).toEqual(['done'])
    expect(stage('done')).toBe('Etap: gotowe')
    expect(stage('fresh')).toBe('Etap: implementacja')
    expect(stage('open')).toBe('Etap: implementacja')
  })
})

describe('a planted link', () => {
  it('is never followed when the stage is written', async () => {
    const target = path.join(state.repo, 'outside.txt')
    fs.writeFileSync(target, 'keep')
    const file = path.join(state.repo, '.skribly', 'tasks', 'done', 'STATE.md')
    fs.rmSync(file)
    fs.symlinkSync(target, file)
    expect(await syncMergedTasks()).toEqual([])
    expect(fs.readFileSync(target, 'utf8')).toBe('keep')
  })
})
