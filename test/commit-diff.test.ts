/*
 * Tests of the diff of a local commit: the parser of the file list (renames carry two paths, a long list is cut) and
 * the service on a real temporary repository (first commit, edit, rename, deletion, binary file, merge against its
 * first parent), with a hash or a path that is not one refused before git runs.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { isCommitHash, parseNameStatus } from '../src/shared/commit-files'

vi.mock('electron', () => import('./helpers/electron'))
const { commitDiff, commitFiles } = await import('../src/main/services/commit-diff')

let dir: string
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  }).trim()
const write = (name: string, data: string | Buffer) => fs.writeFileSync(path.join(dir, name), data)
const commitAll = (message: string) => {
  git('add', '-A')
  git('commit', '-q', '-m', message)
  return git('rev-parse', 'HEAD')
}
const hashes: Record<'first' | 'edit' | 'move' | 'merge', string> = { first: '', edit: '', move: '', merge: '' }

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-commit-'))
  git('init', '-q', '-b', 'main')
  write('zażółć notes.txt', 'one\ntwo\n')
  write('gone.ts', 'export {}\n')
  write('long.txt', 'a\nb\nc\nd\ne\nf\ng\nh\n')
  hashes.first = commitAll('first')
  write('zażółć notes.txt', 'one\nTWO\n')
  write('logo.bin', Buffer.from([0, 1, 2, 255]))
  fs.rmSync(path.join(dir, 'gone.ts'))
  hashes.edit = commitAll('edit')
  git('mv', 'long.txt', 'moved.txt')
  write('moved.txt', 'a\nb\nc\nd\ne\nf\ng\nH\n')
  hashes.move = commitAll('move')
  git('switch', '-q', '-c', 'side', hashes.edit)
  write('side.txt', 'side\n')
  commitAll('side')
  git('switch', '-q', 'main')
  git('merge', '-q', '--no-ff', '-m', 'merge', 'side')
  hashes.merge = git('rev-parse', 'HEAD')
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('parseNameStatus', () => {
  it('reads plain entries, renames, copies and a type change', () => {
    const text = ['A', 'a b.ts', 'R090', 'old.ts', 'new.ts', 'C100', 'x', 'y', 'T', 'link', 'D', 'z', ''].join('\0')
    expect(parseNameStatus(text)).toEqual({
      files: [
        { path: 'a b.ts', kind: 'added' },
        { path: 'new.ts', from: 'old.ts', kind: 'renamed' },
        { path: 'y', from: 'x', kind: 'added' },
        { path: 'link', kind: 'modified' },
        { path: 'z', kind: 'deleted' }
      ],
      more: 0
    })
    expect(parseNameStatus('')).toEqual({ files: [], more: 0 })
  })

  it('cuts a long list and counts the rest', () => {
    const text = Array.from({ length: 5 }, (_, i) => `M\0f${i}\0`).join('')
    const cut = parseNameStatus(text, 2)
    expect(cut.files.map((f) => f.path)).toEqual(['f0', 'f1'])
    expect(cut.more).toBe(3)
  })
})

describe('the files and the diff of a commit', () => {
  it('compares the first commit with nothing', async () => {
    const { files } = await commitFiles(dir, hashes.first)
    expect(files.map((f) => `${f.kind} ${f.path}`).toSorted()).toEqual([
      'added gone.ts',
      'added long.txt',
      'added zażółć notes.txt'
    ])
    expect(await commitDiff(dir, hashes.first, 'gone.ts')).toEqual({
      original: '',
      modified: 'export {}\n',
      language: 'typescript'
    })
  })

  it('shows an edit, a deletion and a binary file', async () => {
    const { files } = await commitFiles(dir, hashes.edit.slice(0, 10))
    expect(files.map((f) => `${f.kind} ${f.path}`).toSorted()).toEqual([
      'added logo.bin',
      'deleted gone.ts',
      'modified zażółć notes.txt'
    ])
    expect(await commitDiff(dir, hashes.edit, 'zażółć notes.txt')).toMatchObject({
      original: 'one\ntwo\n',
      modified: 'one\nTWO\n'
    })
    expect(await commitDiff(dir, hashes.edit, 'gone.ts')).toMatchObject({ original: 'export {}\n', modified: '' })
    expect((await commitDiff(dir, hashes.edit, 'logo.bin')).binary).toBe(true)
  })

  it('follows a rename to the old path', async () => {
    const { files } = await commitFiles(dir, hashes.move)
    expect(files).toEqual([{ path: 'moved.txt', from: 'long.txt', kind: 'renamed' }])
    const d = await commitDiff(dir, hashes.move, 'moved.txt', 'long.txt')
    expect([d.original.endsWith('h\n'), d.modified.endsWith('H\n')]).toEqual([true, true])
  })

  it('compares a merge with its first parent', async () => {
    expect((await commitFiles(dir, hashes.merge)).files).toEqual([{ path: 'side.txt', kind: 'added' }])
  })

  it('refuses what is not a hash or a path, and an unknown commit', async () => {
    for (const bad of ['--output=x', 'HEAD', '', 'abc', `${hashes.first} `, 7]) expect(isCommitHash(bad)).toBe(false)
    await expect(commitFiles(dir, '--output=x')).rejects.toThrow('Niepoprawny identyfikator commita.')
    await expect(commitDiff(dir, 'HEAD', 'gone.ts')).rejects.toThrow('Niepoprawny identyfikator commita.')
    await expect(commitDiff(dir, hashes.first, '')).rejects.toThrow('Niepoprawna ścieżka pliku.')
    await expect(commitFiles(dir, 'deadbeefdeadbeef')).rejects.toThrow(/deadbeefdeadbeef/)
  })
})
