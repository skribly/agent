/*
 * Tests of the file list of git.stage and git.discard: a list that is not an array, such as a single path given as a text,
 * or a list with an item that is not a text, is refused with "Niepoprawna lista plików." and changes nothing. Before,
 * git.stage spread a text into its characters and staged every file whose name was one of them, and git.discard threw
 * "files.map is not a function". A list of paths still stages and discards.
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
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-git-list-'))
  g('init', '-q', '-b', 'main')
  g('config', 'user.email', 'test@example.com')
  g('config', 'user.name', 'Test')
  fs.writeFileSync(path.join(dir, 'a'), 'a\n')
  fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n')
  g('add', '.')
  g('commit', '-q', '-m', 'init')
})

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('git file list type', () => {
  it('refuses to stage a path given as a text and stages nothing', async () => {
    fs.writeFileSync(path.join(dir, 'a'), 'changed\n')
    await expect(git.stage(dir, 'a.txt' as unknown as string[], true)).rejects.toThrow('Niepoprawna lista plików.')
    expect(g('diff', '--cached', '--name-only')).toBe('')
  })

  it('refuses to stage a list with an item that is not a text', async () => {
    await expect(git.stage(dir, ['b.txt', 5] as unknown as string[], true)).rejects.toThrow('Niepoprawna lista plików.')
    expect(g('diff', '--cached', '--name-only')).toBe('')
  })

  it('refuses to discard a path given as a text and discards nothing', async () => {
    fs.writeFileSync(path.join(dir, 'b.txt'), 'changed\n')
    await expect(git.discard(dir, 'b.txt' as unknown as string[])).rejects.toThrow('Niepoprawna lista plików.')
    expect(fs.readFileSync(path.join(dir, 'b.txt'), 'utf8')).toBe('changed\n')
  })

  it('still stages and discards a list of paths', async () => {
    await git.stage(dir, ['b.txt'], true)
    expect(g('diff', '--cached', '--name-only')).toBe('b.txt')
    await git.stage(dir, ['b.txt'], false)
    await git.discard(dir, ['b.txt', 'a'])
    expect(fs.readFileSync(path.join(dir, 'b.txt'), 'utf8')).toBe('b\n')
    expect(fs.readFileSync(path.join(dir, 'a'), 'utf8')).toBe('a\n')
  })
})
