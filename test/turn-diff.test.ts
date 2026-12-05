/*
 * The last-turn scope of the review page on a real temporary git repository: the snapshot tree of the working folder
 * leaves the folder and the index alone, skips ignored files, and the diff since a turn started lists only what changed
 * after it, untracked files too. The snapshots service starts a turn when an agent pane starts working.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { TerminalInfo } from '../src/shared/types'
import { reviewScope } from '../src/shared/review'
import { must } from './helpers/must'

vi.mock('electron', () => import('./helpers/electron'))
const { reviewTurnFiles, snapshotTree } = await import('../src/main/services/git')
const { lastTurn, onTerminalStatus, startTurn } = await import('../src/main/services/turn-snapshots')

let dir: string
const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' })
const write = (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text)

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-turn-'))
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 't@example.com')
  git('config', 'user.name', 't')
  write('.gitignore', 'secret.env\n')
  write('a.txt', 'one\n')
  write('b.txt', 'two\n')
  git('add', '.')
  git('commit', '-q', '-m', 'init')
  write('a.txt', 'one\nedited before the turn\n')
  write('loose.txt', 'untracked before the turn\n')
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const info = (status: TerminalInfo['status'], patch: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id: 'p1',
  kind: 'claude',
  title: 'Claude',
  cwd: dir,
  status,
  startedAt: '2026-11-28T10:00:00Z',
  agent: 'claude',
  seen: false,
  ...patch
})

describe('last turn diff', () => {
  it('reads the scope of the page', () => {
    expect(reviewScope('turn')).toBe('turn')
    expect(reviewScope('merge-request')).toBe('merge-request')
    expect(reviewScope('nope')).toBe('uncommitted')
  })

  it('snapshots the folder without touching the index', async () => {
    const status = git('status', '--porcelain')
    const tree = must(await snapshotTree(dir))
    expect(tree).toMatch(/^[0-9a-f]{40}$/)
    expect(git('status', '--porcelain')).toBe(status)
    expect(git('ls-tree', '--name-only', tree).split('\n')).toContain('loose.txt')
  })

  it('lists only what changed since the turn started', async () => {
    const turn = must(await startTurn(dir, new Date('2026-11-28T12:00:00Z')))
    expect(turn.at).toBe('2026-11-28T12:00:00.000Z')
    expect(await reviewTurnFiles(dir, turn.tree)).toEqual([])
    write('b.txt', 'two\nby the agent\n')
    write('new.txt', 'created by the agent\n')
    write('secret.env', 'TOKEN=x\n')
    const files = await reviewTurnFiles(dir, turn.tree)
    expect(files.map((f) => f.path)).toEqual(['b.txt', 'new.txt'])
    expect(must(files[1]).kind).toBe('added')
    expect(must(files[0]).additions).toBe(1)
  })

  it('starts a turn when an agent pane starts working, not on a shell, a repeated status or after an answered question', async () => {
    const before = must(await lastTurn(dir))
    onTerminalStatus(info('working', { agent: undefined, kind: 'shell' }))
    expect(await lastTurn(dir)).toEqual(before)
    onTerminalStatus(info('idle'))
    onTerminalStatus(info('working'))
    const next = must(await lastTurn(dir))
    expect(next.at).not.toBe(before.at)
    onTerminalStatus(info('working'))
    expect(await lastTurn(dir)).toEqual(next)
    onTerminalStatus(info('blocked'))
    onTerminalStatus(info('working'))
    expect(await lastTurn(dir)).toEqual(next)
    expect(await reviewTurnFiles(dir, next.tree)).toEqual([])
  })

  it('has no turn for a folder no agent worked in', async () => {
    expect(await lastTurn(path.join(dir, 'elsewhere'))).toBeUndefined()
  })
})
