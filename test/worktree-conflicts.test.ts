/*
 * Tests which worktrees are reported as conflicting, on real repositories in a temporary folder: two branches that
 * changed the same line, a tree with changes that are not committed yet, a new file that both sides made, and none for
 * changes in other places or for merged work. A tree that git cannot compare is told about. The trial leaves the
 * repository as it was: the same objects, refs, index and files. Folder and branch names with spaces and shell
 * characters stay names.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '../src/shared/types'

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/settings', () => ({ getSettings: () => ({}) }))
vi.mock('../src/main/services/tasks', () => ({ slug: (s: string) => s }))
const { worktreeConflicts } = await import('../src/main/services/worktree-conflicts')

let root = ''
let repo = ''
let project: Project
const LINES = 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n'

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' })
const write = (cwd: string, file: string, text: string): void => fs.writeFileSync(path.join(cwd, file), text)
const commit = (cwd: string, file: string, text: string): void => {
  write(cwd, file, text)
  git(cwd, 'add', file)
  git(cwd, 'commit', '-q', '-m', `change ${file}`)
}
const tree = (branch: string): string => {
  const folder = path.join(root, 'trees', branch.replace(/[^\w $()]/g, '-'))
  git(repo, 'worktree', 'add', '-q', '-b', branch, folder)
  return folder
}
const found = async () => {
  const { pairs, ...rest } = await worktreeConflicts([project])
  expect(rest).toEqual({ skipped: 0, oldGit: false, failed: false })
  return pairs.map((pair) => ({ trees: pair.paths.map((one) => path.basename(one)).toSorted(), files: pair.files }))
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-wtc-')))
  repo = path.join(root, 'repo')
  fs.mkdirSync(path.join(root, 'trees'))
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  git(repo, 'config', 'user.email', 't@example.com')
  git(repo, 'config', 'user.name', 't')
  commit(repo, 'a.txt', LINES)
  project = { id: 'p1', name: 'repo', path: repo, color: '#000', addedAt: '', config: { baseBranch: 'main' } }
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

describe('worktrees that will conflict', () => {
  it('are two branches that changed the same line, and not one that changed another place', async () => {
    commit(tree('feat/first'), 'a.txt', LINES.replace('one', 'ONE'))
    commit(tree("feat/$(touch PWNED) 'x'".replace(/[ ']/g, '-')), 'a.txt', LINES.replace('one', 'uno'))
    commit(tree('feat/other-place'), 'a.txt', LINES.replace('eight', 'EIGHT'))
    expect(await found()).toEqual([{ trees: ['feat-$(touch-PWNED)--x-', 'feat-first'], files: ['a.txt'] }])
    expect(fs.existsSync(path.join(repo, 'PWNED'))).toBe(false)
  })

  it('are found from changes that are not committed yet, with new files too', async () => {
    const first = tree('feat/first')
    const second = tree('feat/second')
    write(first, 'a.txt', LINES.replace('two', 'TWO'))
    write(second, 'a.txt', LINES.replace('two', 'dos'))
    write(first, 'nowy plik ą.txt', 'from the first\n')
    write(second, 'nowy plik ą.txt', 'from the second\n')
    write(second, 'only-here.txt', 'nothing to compare\n')
    expect(await found()).toEqual([{ trees: ['feat-first', 'feat-second'], files: ['a.txt', 'nowy plik ą.txt'] }])
  })

  it('include the main folder when it holds work of its own', async () => {
    commit(tree('feat/first'), 'a.txt', LINES.replace('three', 'THREE'))
    expect(await found()).toEqual([])
    write(repo, 'a.txt', LINES.replace('three', 'tres'))
    expect(await found()).toEqual([{ trees: ['feat-first', 'repo'], files: ['a.txt'] }])
  })

  it('are none after one of them was merged and the other one took the change', async () => {
    const first = tree('feat/first')
    const second = tree('feat/second')
    commit(first, 'a.txt', LINES.replace('one', 'ONE'))
    commit(second, 'a.txt', LINES.replace('one', 'uno'))
    git(repo, 'merge', '-q', '--ff-only', 'feat/first')
    git(second, 'merge', '-q', '-X', 'ours', 'main')
    expect(await found()).toEqual([])
  })

  it('are not ruled out when git could not compare one of the trees', async () => {
    const stranger = tree('feat/no-common-past')
    git(stranger, 'checkout', '-q', '--orphan', 'alone')
    git(stranger, 'commit', '-q', '-m', 'a history of its own')
    commit(tree('feat/first'), 'a.txt', LINES.replace('one', 'ONE'))
    expect(await worktreeConflicts([project])).toEqual({ pairs: [], skipped: 0, oldGit: false, failed: true })
  })

  it('leave the repository exactly as it was', async () => {
    const first = tree('feat/first')
    const second = tree('feat/second')
    write(first, 'a.txt', LINES.replace('two', 'TWO'))
    write(first, 'new.txt', 'first\n')
    commit(second, 'a.txt', LINES.replace('two', 'dos'))
    write(second, 'new.txt', 'second\n')
    const state = () => ({
      objects: git(repo, 'count-objects', '-v'),
      refs: git(repo, 'for-each-ref'),
      index: fs
        .readFileSync(path.resolve(first, git(first, 'rev-parse', '--git-path', 'index').trim()))
        .toString('hex'),
      status: git(first, 'status', '--porcelain'),
      temp: fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('skribly-trial-'))
    })
    git(first, 'status')
    const before = state()
    expect(await found()).toEqual([{ trees: ['feat-first', 'feat-second'], files: ['a.txt', 'new.txt'] }])
    expect(state()).toEqual(before)
  })

  it('are not looked for in a folder that is not a repository', async () => {
    project = { ...project, path: path.join(root, 'trees') }
    expect(await found()).toEqual([])
  })
})
