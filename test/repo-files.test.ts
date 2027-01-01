/*
 * Tests the list of files of a repository that holds other repositories (src/main/services/repo-files.ts): a new one,
 * one added to the index and one inside another give their own files without the ignored ones, an empty one stays as a
 * folder, a limit cuts the list, and the file tree has no entry without a name.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { FileNode } from '@shared/types'
import { tree } from '../src/main/services/files'
import { repoFiles } from '../src/main/services/repo-files'

let root = ''

const git = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
    cwd: path.join(root, dir),
    stdio: 'ignore'
  })
const put = (file: string, text = 'x') => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  fs.writeFileSync(path.join(root, file), text)
}
const names = (nodes: FileNode[]): string[] => nodes.flatMap((node) => [node.name, ...names(node.children ?? [])])

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-files-'))
  for (const dir of ['', 'fresh', 'fresh/inner', 'added', 'empty']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true })
    git(dir, 'init', '-q')
  }
  put('top.md')
  put('fresh/.gitignore', 'secret.txt\n')
  put('fresh/secret.txt')
  put('fresh/src/model.py')
  put('fresh/inner/deep.txt')
  put('added/kept.txt')
  git('added', 'add', '.')
  git('added', 'commit', '-qm', 'first')
  git('', 'add', 'top.md', 'added')
})

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

it('lists the files of the repositories inside', async () => {
  expect((await repoFiles(root, 100)).toSorted()).toStrictEqual([
    'added/kept.txt',
    'empty/',
    'fresh/.gitignore',
    'fresh/inner/deep.txt',
    'fresh/src/model.py',
    'top.md'
  ])
})

it('stops at the limit', async () => {
  expect(await repoFiles(root, 3)).toHaveLength(3)
})

it('builds a tree without an empty name', async () => {
  const nodes = await tree(root)
  expect(names(nodes)).not.toContain('')
  expect(nodes.find((node) => node.name === 'empty')).toMatchObject({ dir: true, children: [] })
  expect(nodes.find((node) => node.name === 'added')?.children?.map((node) => node.name)).toStrictEqual(['kept.txt'])
})
