/*
 * Tests that git.diff tells the review which files take line notes: a binary file is flagged, a deleted file
 * (in the working tree and in the index) is flagged, and a plain edit or an emptied file is neither.
 * It runs real git on a temporary repository.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
const { diff } = await import('../src/main/services/git')

let dir: string
const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-diff-'))
  git('init', '-q')
  git('config', 'user.email', 't@example.com')
  git('config', 'user.name', 't')
  fs.writeFileSync(path.join(dir, 'my notes.txt'), 'one\ntwo\n')
  fs.writeFileSync(path.join(dir, 'logo.bin'), Buffer.from([0, 1, 2, 3, 0, 255]))
  fs.writeFileSync(path.join(dir, 'gone.txt'), 'bye\n')
  fs.writeFileSync(path.join(dir, 'gone staged.txt'), 'bye\n')
  fs.writeFileSync(path.join(dir, 'empty.txt'), 'full\n')
  git('add', '.')
  git('commit', '-q', '-m', 'init')
  fs.writeFileSync(path.join(dir, 'my notes.txt'), 'one\nTWO\n')
  fs.writeFileSync(path.join(dir, 'logo.bin'), Buffer.from([0, 9, 9, 9, 0, 255]))
  fs.rmSync(path.join(dir, 'gone.txt'))
  git('rm', '-q', 'gone staged.txt')
  fs.writeFileSync(path.join(dir, 'empty.txt'), '')
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('git.diff flags', () => {
  it('leaves a plain edit and an emptied file unflagged', async () => {
    const edit = await diff(dir, 'my notes.txt', false)
    expect(edit).toMatchObject({ original: 'one\ntwo\n', modified: 'one\nTWO\n' })
    expect(edit.binary).toBeUndefined()
    expect(edit.deleted).toBeUndefined()
    expect((await diff(dir, 'empty.txt', false)).deleted).toBeUndefined()
  })
  it('flags a binary file', async () => {
    expect((await diff(dir, 'logo.bin', false)).binary).toBe(true)
  })
  it('flags a file deleted in the working tree and one deleted in the index', async () => {
    expect((await diff(dir, 'gone.txt', false)).deleted).toBe(true)
    expect((await diff(dir, 'gone staged.txt', true)).deleted).toBe(true)
  })
})
