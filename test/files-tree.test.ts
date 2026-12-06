/*
 * Tests the project file tree and reads of the file service (src/main/services/files.ts) on a temporary folder that
 * is not a Git repository: folders come before files and both are sorted by name, dependency and build folders are
 * skipped, a binary file or one over 2 MB is reported as too large instead of being read, a written file creates its
 * folders, and stat answers the size of a file and null for a folder or a missing path.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { read, stat, tree, write } from '../src/main/services/files'

let root: string

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'files-tree-'))
  for (const [file, text] of [
    ['b.ts', 'b'],
    ['a.md', '# a'],
    ['src/z.ts', 'z'],
    ['src/lib/y.ts', 'y'],
    ['node_modules/dep/index.js', 'x'],
    ['dist/out.js', 'x'],
    ['.git/HEAD', 'x']
  ] as const) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), text)
  }
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('file tree', () => {
  it('lists folders first, sorted, and skips dependency and build folders', async () => {
    const nodes = await tree(root)
    expect(nodes.map((n) => n.path)).toStrictEqual(['src', 'a.md', 'b.ts'])
    expect(nodes[0]?.children?.map((n) => n.path)).toStrictEqual(['src/lib', 'src/z.ts'])
    expect(nodes[0]?.children?.[0]?.children?.map((n) => n.name)).toStrictEqual(['y.ts'])
  })
})

describe('file read and write', () => {
  it('reads text with its language and reports binary or large files as too large', () => {
    expect(read(root, 'b.ts')).toMatchObject({ content: 'b' })
    fs.writeFileSync(path.join(root, 'img.bin'), Buffer.from([0x89, 0x50, 0x00, 0x01]))
    expect(read(root, 'img.bin')).toStrictEqual({ content: '', language: 'plaintext', tooLarge: true })
    fs.writeFileSync(path.join(root, 'big.txt'), 'a'.repeat(2 * 1024 * 1024 + 1))
    expect(read(root, 'big.txt').tooLarge).toBe(true)
  })

  it('writes a file with its folders and answers stat', () => {
    write(root, 'new/deep/c.ts', 'export {}')
    expect(fs.readFileSync(path.join(root, 'new', 'deep', 'c.ts'), 'utf8')).toBe('export {}')
    expect(stat(root, 'new/deep/c.ts')?.size).toBe(9)
    expect(stat(root, 'new')).toBeNull()
    expect(stat(root, 'missing.ts')).toBeNull()
  })
})
