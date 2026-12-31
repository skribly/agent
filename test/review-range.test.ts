/*
 * The changes between two chosen points on a real temporary git repository: two commits in both directions, two turns of
 * an agent, a turn and the folder now with an untracked file, and the refusal of a point that is not in the repository or
 * no longer kept. The turns of a folder are kept in order and only the newest ones.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { commitPoint, NOW, turnPoint } from '../src/shared/compare-range'
import type { ReviewFile } from '../src/shared/review'

vi.mock('electron', () => import('./helpers/electron'))
const { reviewRangeFiles, reviewTurns } = await import('../src/main/services/review-range')
const { KEPT_TURNS, lastTurn, onTerminalStatus, startTurn, turnsOf } =
  await import('../src/main/services/turn-snapshots')

let dir: string
let first = ''
let second = ''
const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
const write = (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text)
const shape = (files: ReviewFile[]) => files.map((f) => `${f.kind} ${f.path} +${f.additions} -${f.deletions}`)

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-range-'))
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 't@example.com')
  git('config', 'user.name', 't')
  write('a.txt', 'one\n')
  git('add', '.')
  git('commit', '-q', '-m', 'first')
  first = commitPoint(git('rev-parse', 'HEAD'))
  write('a.txt', 'one\ntwo\n')
  write('b.txt', 'new\n')
  git('add', '.')
  git('commit', '-q', '-m', 'second')
  second = commitPoint(git('rev-parse', 'HEAD'))
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('the changes between two points', () => {
  it('compares two commits, in both directions', async () => {
    expect(shape(await reviewRangeFiles(dir, { from: first, to: second }))).toEqual([
      'modified a.txt +1 -0',
      'added b.txt +1 -0'
    ])
    expect(shape(await reviewRangeFiles(dir, { from: second, to: first }))).toEqual([
      'modified a.txt +0 -1',
      'deleted b.txt +0 -1'
    ])
    expect(await reviewRangeFiles(dir, { from: second, to: second })).toEqual([])
  })

  it('compares the starts of two turns, and a turn with the folder now', async () => {
    await startTurn(dir, new Date('2026-12-31T10:00:00Z'), { agent: 'claude', title: 'WEB-1' })
    write('a.txt', 'one\ntwo\nby the first turn\n')
    await startTurn(dir, new Date('2026-12-31T10:20:00Z'), { agent: 'codex' })
    write('loose.txt', 'by the second turn\n')
    const [later, earlier] = await reviewTurns(dir)
    expect(earlier).toEqual({ at: '2026-12-31T10:00:00.000Z', agent: 'claude', title: 'WEB-1' })
    expect(JSON.stringify([later, earlier])).not.toContain('tree')
    const turns = { from: turnPoint(earlier.at), to: turnPoint(later.at) }
    expect(shape(await reviewRangeFiles(dir, turns))).toEqual(['modified a.txt +1 -0'])
    expect(shape(await reviewRangeFiles(dir, { from: turns.to, to: NOW }))).toEqual(['added loose.txt +1 -0'])
    expect(shape(await reviewRangeFiles(dir, { from: second, to: NOW }))).toEqual([
      'modified a.txt +1 -0',
      'added loose.txt +1 -0'
    ])
    expect(git('status', '--porcelain')).toBe('M a.txt\n?? loose.txt')
  })

  it('refuses a point it cannot find', async () => {
    const missing = commitPoint('d'.repeat(40))
    await expect(reviewRangeFiles(dir, { from: missing, to: NOW })).rejects.toThrow('Tego commita nie ma już')
    const gone = turnPoint('2026-01-01T00:00:00.000Z')
    await expect(reviewRangeFiles(dir, { from: gone, to: NOW })).rejects.toThrow('Tej tury nie ma już')
    await expect(reviewRangeFiles(dir, { from: 'HEAD', to: NOW })).rejects.toThrow('Wybierz dwa punkty')
    await expect(reviewRangeFiles(dir, undefined)).rejects.toThrow('Wybierz dwa punkty')
  })
})

describe('the kept turns of a folder', () => {
  it('names the pane that worked and drops the oldest turns', async () => {
    const info = { id: 'p1', kind: 'claude', title: 'Claude', name: 'Login', cwd: dir, agent: 'claude' } as const
    onTerminalStatus({ ...info, status: 'working', startedAt: '2026-12-31T10:00:00Z', seen: false })
    expect(await lastTurn(dir)).toMatchObject({ agent: 'claude', title: 'Login' })
    const minutes = Array.from({ length: KEPT_TURNS }, (_, i) => new Date(Date.UTC(2027, 0, 1, 0, i)))
    await Promise.all(minutes.map((at) => startTurn(dir, at)))
    const kept = await turnsOf(dir)
    expect(kept).toHaveLength(KEPT_TURNS)
    expect(kept[0].at).toBe('2027-01-01T00:00:00.000Z')
  })
})
