/*
 * Tests the Worktrees view's service on real temporary repositories: the listing (branch, last commit, distance to
 * the upstream and to the main branch, clean or not, merged, the pane working in a tree), every refusal of the removal
 * (main folder, locked, changes, not pushed nor merged, a pane inside, a path git does not list), a removal that
 * keeps the branch, and a folder with spaces holding a branch full of shell characters that no shell ever reads (git
 * itself refuses a space in a branch name, so the spaces are in the folder).
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Project, TerminalInfo } from '@shared/types'
import { canRemove, filterRows, parseTreeStatus, removalBlockers, type WorktreeRow } from '@shared/worktree-board'
import { must } from './helpers/must'

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/projects', () => ({ getProject: vi.fn<(...args: unknown[]) => unknown>() }))
vi.mock('../src/main/services/settings', () => ({ getSettings: vi.fn<() => object>(() => ({})) }))
vi.mock('../src/main/services/tasks', () => ({ slug: (s: string) => s }))
const { worktreeBoard, removeWorktreeChecked } = await import('../src/main/services/worktree-board')

const SHELLY = "feat/$(touch${IFS}PWNED);echo`id`&'q'|x\"y"
let root: string
let repo: string
let trees: string
let project: Project

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' })
const commit = (cwd: string, file: string, text: string, message: string) => {
  fs.writeFileSync(path.join(cwd, file), text)
  run(cwd, 'add', file)
  run(cwd, 'commit', '-q', '-m', message)
}
const tree = (name: string) => path.join(trees, name)
const pane = (id: string, cwd: string, extra: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id,
  kind: 'claude',
  agent: 'claude',
  title: `Claude ${id}`,
  cwd,
  status: 'working',
  startedAt: '2026-11-11T10:00:00.000Z',
  seen: true,
  ...extra
})
const refusal = async (dir: string, panes: TerminalInfo[] = []) => {
  const message = await removeWorktreeChecked(project, dir, panes).then(
    () => 'removed',
    (e: Error) => e.message
  )
  return { message, kept: fs.existsSync(dir) }
}
const rowOf = (rows: WorktreeRow[], dir: string) =>
  must(rows.find((r) => fs.realpathSync(r.path) === fs.realpathSync(dir)))

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-wtb-'))
  const origin = path.join(root, 'origin.git')
  repo = path.join(root, 'repo')
  trees = path.join(root, 'trees')
  fs.mkdirSync(trees)
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  run(repo, 'config', 'user.email', 't@example.com')
  run(repo, 'config', 'user.name', 't')
  run(repo, 'remote', 'add', 'origin', origin)
  commit(repo, 'a.txt', 'one\n', 'init')
  run(repo, 'push', '-q', '-u', 'origin', 'main')

  run(repo, 'worktree', 'add', '-q', '-b', 'feat/merged', tree('merged'))
  commit(tree('merged'), 'm.txt', 'm\n', 'merged work')
  run(repo, 'merge', '-q', '--ff-only', 'feat/merged')

  run(repo, 'worktree', 'add', '-q', '-b', SHELLY, tree('with space & $(x)'))
  commit(tree('with space & $(x)'), 's.txt', 's\n', 'shelly work')
  run(tree('with space & $(x)'), 'push', '-q', '-u', 'origin', SHELLY)

  run(repo, 'worktree', 'add', '-q', '-b', 'feat/dirty', tree('dirty'))
  fs.writeFileSync(path.join(tree('dirty'), 'new.txt'), 'untracked\n')

  run(repo, 'worktree', 'add', '-q', '-b', 'feat/local', tree('local'))
  commit(tree('local'), 'l.txt', 'l\n', 'local only')
  commit(tree('local'), 'l2.txt', 'l\n', 'local only 2')

  run(repo, 'worktree', 'add', '-q', '-b', 'feat/busy', tree('busy'))
  fs.mkdirSync(path.join(tree('busy'), 'sub'))

  run(repo, 'worktree', 'add', '-q', '-b', 'feat/locked', tree('locked'))
  run(repo, 'worktree', 'lock', tree('locked'))
  commit(repo, 'b.txt', 'later\n', 'later on main')

  project = {
    id: 'p1',
    name: 'repo',
    path: repo,
    color: '#000',
    addedAt: '2026-11-11T00:00:00.000Z',
    config: { baseBranch: 'main' }
  }
})
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

describe('worktreeBoard', () => {
  it('lists every tree with its branch, commit, distances, state and pane', async () => {
    const panes = [pane('t1', path.join(tree('busy'), 'sub')), pane('t2', repo, { status: 'exited' })]
    const board = await worktreeBoard([project], panes)
    expect(board.errors).toEqual([])
    expect(board.rows).toHaveLength(7)
    const main = rowOf(board.rows, repo)
    expect(main).toMatchObject({ main: true, branch: 'main', changes: 0, merged: true, panes: [] })
    expect(main.upstream).toBe('origin/main')
    expect(main).toMatchObject({ ahead: 2, behind: 0, aheadMain: 0, behindMain: 0 })

    const merged = rowOf(board.rows, tree('merged'))
    expect(merged).toMatchObject({ branch: 'feat/merged', merged: true, pushed: false, changes: 0 })
    expect(merged.upstream).toBeUndefined()
    expect(must(merged.commit).subject).toBe('merged work')
    expect(Date.now() - must(merged.commit).time).toBeLessThan(10 * 60_000)

    const local = rowOf(board.rows, tree('local'))
    expect(local).toMatchObject({ merged: false, pushed: false, aheadMain: 2, behindMain: 1 })

    expect(rowOf(board.rows, tree('dirty')).changes).toBe(1)
    expect(rowOf(board.rows, tree('locked')).locked).toBe(true)
    expect(rowOf(board.rows, tree('busy')).panes.map((p) => p.id)).toEqual(['t1'])

    const shelly = rowOf(board.rows, tree('with space & $(x)'))
    expect(shelly).toMatchObject({ branch: SHELLY, pushed: true, ahead: 0, behind: 0 })
  })

  it('reports a project whose folder is gone instead of failing the board', async () => {
    const gone = { ...project, id: 'p2', name: 'gone', path: path.join(root, 'nope') }
    const board = await worktreeBoard([project, gone], [])
    expect(board.errors.map((e) => e.projectId)).toEqual(['p2'])
    expect(board.rows.length).toBe(7)
  })

  it('filters by dirty, merged and no agent, and searches', async () => {
    const board = await worktreeBoard([project], [pane('t1', tree('busy'))])
    expect(filterRows(board.rows, 'dirty', '').map((r) => r.branch)).toEqual(['feat/dirty'])
    expect(
      filterRows(board.rows, 'merged', '')
        .map((r) => r.branch)
        .toSorted()
    ).toEqual(['feat/busy', 'feat/dirty', 'feat/locked', 'feat/merged', 'main'])
    expect(filterRows(board.rows, 'idle', '').some((r) => r.branch === 'feat/busy')).toBe(false)
    expect(filterRows(board.rows, 'all', 'LOCAL ONLY').map((r) => r.branch)).toEqual(['feat/local'])
  })
})

describe('removeWorktreeChecked', () => {
  it('refuses the main folder', async () => {
    expect(await refusal(repo)).toEqual({ message: expect.stringMatching(/główny folder/), kept: true })
  })
  it('refuses a locked tree', async () => {
    expect(await refusal(tree('locked'))).toEqual({ message: expect.stringMatching(/zablokowane/), kept: true })
  })
  it('refuses a tree with changes', async () => {
    expect(await refusal(tree('dirty'))).toEqual({ message: expect.stringMatching(/zmiany: 1/), kept: true })
  })
  it('refuses a branch neither pushed nor merged', async () => {
    expect(await refusal(tree('local'))).toEqual({ message: expect.stringMatching(/ani scalona/), kept: true })
  })
  it('refuses a tree a pane works in, even in a subfolder', async () => {
    const panes = [pane('t9', path.join(tree('busy'), 'sub'))]
    expect(await refusal(tree('busy'), panes)).toEqual({
      message: expect.stringMatching(/panel: Claude t9/),
      kept: true
    })
  })
  it('refuses a path git does not list', async () => {
    await expect(removeWorktreeChecked(project, path.join(root, 'elsewhere'), [])).rejects.toThrow(/nie ma już/)
  })

  it('removes a merged clean tree and keeps its branch', async () => {
    await removeWorktreeChecked(project, tree('merged'), [pane('t3', repo)])
    expect(fs.existsSync(tree('merged'))).toBe(false)
    expect(run(repo, 'branch', '--list', 'feat/merged').trim()).toContain('feat/merged')
  })

  it('removes a pushed tree with spaces and shell characters, which no shell reads', async () => {
    const dir = tree('with space & $(x)')
    await removeWorktreeChecked(project, dir, [])
    expect(fs.existsSync(dir)).toBe(false)
    expect(run(repo, 'branch', '--list', SHELLY)).toContain(SHELLY)
    for (const where of [root, repo, trees, process.cwd()]) expect(fs.existsSync(path.join(where, 'PWNED'))).toBe(false)
  })

  it('lets an exited pane or one on another machine not block', async () => {
    run(repo, 'worktree', 'add', '-q', '-b', 'feat/quiet', tree('quiet'))
    await removeWorktreeChecked(project, tree('quiet'), [
      pane('t4', tree('quiet'), { status: 'exited' }),
      pane('t5', tree('quiet'), { machine: 'box' })
    ])
    expect(fs.existsSync(tree('quiet'))).toBe(false)
  })
})

describe('shared rules', () => {
  const base: WorktreeRow = {
    projectId: 'p',
    projectName: 'p',
    path: '/x',
    branch: 'b',
    detached: false,
    main: false,
    locked: false,
    missing: false,
    head: 'h',
    changes: 0,
    merged: true,
    pushed: false,
    panes: []
  }
  it('allows only a clean, merged or pushed tree with no pane', () => {
    expect(canRemove(base)).toBe(true)
    expect(canRemove({ ...base, merged: false, pushed: true })).toBe(true)
    expect(removalBlockers({ ...base, changes: null })).toEqual(['Nie udało się odczytać stanu drzewa.'])
    expect(removalBlockers({ ...base, missing: true })).toEqual(['Folder drzewa nie istnieje.'])
    expect(removalBlockers({ ...base, merged: false, detached: true })[0]).toMatch(/Odłączony HEAD/)
  })

  it('parses a status with a rename, an untracked file and a gone upstream', () => {
    const text = [
      '# branch.oid abc',
      '# branch.head feat/x',
      '# branch.upstream origin/feat/x',
      '2 R. N... 100644 100644 100644 a b R100 new name.txt',
      'old name.txt',
      '? untracked.txt',
      ''
    ].join('\0')
    expect(parseTreeStatus(text)).toEqual({ branch: 'feat/x', upstream: 'origin/feat/x', changes: 2 })
    expect(parseTreeStatus('# branch.head (detached)\0').branch).toBe('')
  })
})
