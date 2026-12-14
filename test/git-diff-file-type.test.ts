/*
 * Tests of the file of git.diff: a file that is not a text, such as a list, is refused with "Niepoprawna ścieżka pliku."
 * instead of the Node error "The "path" argument must be of type string. Received an instance of Array". A text path still
 * returns the diff.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
const git = await import('../src/main/services/git')

let dir: string
const g = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim()

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-git-diff-'))
  g('init', '-q', '-b', 'main')
  g('config', 'user.email', 'test@example.com')
  g('config', 'user.name', 'Test')
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n')
  g('add', '.')
  g('commit', '-q', '-m', 'init')
  fs.writeFileSync(path.join(dir, 'a.txt'), 'b\n')
})

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('git.diff file type', () => {
  it('refuses a file that is a list with a plain message', async () => {
    await expect(git.diff(dir, ['a.txt'] as unknown as string, false)).rejects.toThrow('Niepoprawna ścieżka pliku.')
  })

  it('still returns the diff of a text path', async () => {
    const d = await git.diff(dir, 'a.txt', false)
    expect(d.original).toBe('a\n')
    expect(d.modified).toBe('b\n')
  })
})
