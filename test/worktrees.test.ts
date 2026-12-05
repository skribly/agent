/*
 * Tests parsing of Git worktree porcelain output.
 * The tests verify paths, branches, detached heads, locks, bare repositories, and prunable entries.
 *
 * The fixtures are the output of `git worktree list --porcelain`.
 */

import { describe, expect, it, vi } from 'vitest'
import { parseWorktrees } from '../src/main/services/worktrees'

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/git', () => ({
  excludeLocally: vi.fn<(...args: unknown[]) => unknown>(),
  git: vi.fn<(...args: unknown[]) => unknown>()
}))
vi.mock('../src/main/services/projects', () => ({ getProject: vi.fn<(...args: unknown[]) => unknown>() }))
vi.mock('../src/main/services/settings', () => ({ getSettings: vi.fn<() => object>(() => ({})) }))
vi.mock('../src/main/services/tasks', () => ({ slug: (s: string) => s }))

const PORCELAIN = [
  'worktree /Users/you/code/skribly',
  'HEAD 1111111111111111111111111111111111111111',
  'branch refs/heads/main',
  '',
  'worktree /Users/you/.skribly/worktrees/skribly/feature-login',
  'HEAD 2222222222222222222222222222222222222222',
  'branch refs/heads/feature/login',
  '',
  'worktree /Users/you/.skribly/worktrees/skribly/review',
  'HEAD 3333333333333333333333333333333333333333',
  'detached',
  '',
  'worktree /Volumes/USB/skribly copy',
  'HEAD 4444444444444444444444444444444444444444',
  'branch refs/heads/hotfix/crash',
  'locked portable disk',
  '',
  'worktree /tmp/gone',
  'HEAD 5555555555555555555555555555555555555555',
  'branch refs/heads/old',
  'prunable gitdir file points to non-existent location',
  ''
].join('\n')

describe('parseWorktrees', () => {
  it('czyta bloki porcelain: ścieżkę, HEAD, gałąź, odłączony HEAD i blokadę', () => {
    expect(parseWorktrees(PORCELAIN)).toEqual([
      {
        path: '/Users/you/code/skribly',
        head: '1111111111111111111111111111111111111111',
        branch: 'main',
        main: true,
        locked: false
      },
      {
        path: '/Users/you/.skribly/worktrees/skribly/feature-login',
        head: '2222222222222222222222222222222222222222',
        branch: 'feature/login',
        main: false,
        locked: false
      },
      {
        path: '/Users/you/.skribly/worktrees/skribly/review',
        head: '3333333333333333333333333333333333333333',
        branch: '(odłączony HEAD)',
        main: false,
        locked: false
      },
      {
        path: '/Volumes/USB/skribly copy',
        head: '4444444444444444444444444444444444444444',
        branch: 'hotfix/crash',
        main: false,
        locked: true
      },
      { path: '/tmp/gone', head: '5555555555555555555555555555555555555555', branch: 'old', main: false, locked: false }
    ])
  })

  it('blokada bez powodu to samo słowo „locked”', () => {
    const [, second] = parseWorktrees(
      'worktree /a\nHEAD 1\nbranch refs/heads/main\n\nworktree /b\nHEAD 2\nbranch refs/heads/x\nlocked\n'
    )
    expect(second.locked).toBe(true)
  })

  it('główne repozytorium bare nie ma HEAD ani gałęzi', () => {
    expect(parseWorktrees('worktree /srv/repo.git\nbare\n\nworktree /srv/wt\nHEAD abc\nbranch refs/heads/dev')).toEqual(
      [
        { path: '/srv/repo.git', head: '', branch: '', main: true, locked: false },
        { path: '/srv/wt', head: 'abc', branch: 'dev', main: false, locked: false }
      ]
    )
  })

  it('puste wyjście (np. katalog bez gita) daje pustą listę', () => {
    expect(parseWorktrees('')).toEqual([])
    expect(parseWorktrees('\n\n')).toEqual([])
  })

  it('gałąź z ukośnikami zachowuje pełną nazwę po refs/heads/', () => {
    const [w] = parseWorktrees('worktree /a\nHEAD 1\nbranch refs/heads/users/jan/refs/heads-test')
    expect(w.branch).toBe('users/jan/refs/heads-test')
  })
})
