/*
 * Tests the project path check of the file service (src/main/services/files.ts) on a real temporary folder: `../`
 * and absolute paths are refused, a name that only starts with two dots is not; a symbolic link to a folder outside
 * the project, a link to a file outside and a dangling link are refused for read, write and stat, so nothing outside
 * the project is read or overwritten through them, while a link that stays inside the project still works.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { inside, read, stat, write } from '../src/main/services/files'

const OUTSIDE = 'Ścieżka poza katalogiem projektu.'
let base: string
let project: string
let secret: string

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'files-inside-'))
  project = path.join(base, 'project')
  secret = path.join(base, 'secret')
  fs.mkdirSync(path.join(project, 'docs'), { recursive: true })
  fs.mkdirSync(secret)
  fs.writeFileSync(path.join(secret, 'key.txt'), 'outside')
  fs.writeFileSync(path.join(project, 'docs', 'a.md'), 'inside')
})

afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true })
})

describe('inside', () => {
  it('refuses ../ and absolute paths and accepts names that start with two dots', () => {
    expect(() => inside(project, '../secret/key.txt')).toThrow(OUTSIDE)
    expect(() => inside(project, 'docs/../../secret')).toThrow(OUTSIDE)
    expect(() => inside(project, path.join(secret, 'key.txt'))).toThrow(OUTSIDE)
    expect(inside(project, '..notes/todo.md')).toBe(path.join(project, '..notes', 'todo.md'))
    expect(inside(project, 'new/deep/file.ts')).toBe(path.join(project, 'new', 'deep', 'file.ts'))
  })

  it('refuses a link to a folder outside the project for read, write and stat', () => {
    fs.symlinkSync(secret, path.join(project, 'out'), 'dir')
    expect(() => read(project, 'out/key.txt')).toThrow(OUTSIDE)
    expect(() => write(project, 'out/key.txt', 'changed')).toThrow(OUTSIDE)
    expect(() => write(project, 'out/new.txt', 'new')).toThrow(OUTSIDE)
    expect(stat(project, 'out/key.txt')).toBeNull()
    expect(fs.readFileSync(path.join(secret, 'key.txt'), 'utf8')).toBe('outside')
    expect(fs.existsSync(path.join(secret, 'new.txt'))).toBe(false)
  })

  it('refuses a link to a file outside and a dangling link', () => {
    fs.symlinkSync(path.join(secret, 'key.txt'), path.join(project, 'key.txt'))
    fs.symlinkSync(path.join(secret, 'missing.txt'), path.join(project, 'dangling.txt'))
    expect(() => read(project, 'key.txt')).toThrow(OUTSIDE)
    expect(() => write(project, 'key.txt', 'changed')).toThrow(OUTSIDE)
    expect(() => write(project, 'dangling.txt', 'new')).toThrow(OUTSIDE)
    expect(fs.existsSync(path.join(secret, 'missing.txt'))).toBe(false)
    expect(fs.readFileSync(path.join(secret, 'key.txt'), 'utf8')).toBe('outside')
  })

  it('keeps a link that stays inside the project working', () => {
    fs.symlinkSync(path.join(project, 'docs'), path.join(project, 'manual'), 'dir')
    expect(read(project, 'manual/a.md').content).toBe('inside')
    write(project, 'manual/b.md', 'more')
    expect(fs.readFileSync(path.join(project, 'docs', 'b.md'), 'utf8')).toBe('more')
  })

  it('works for a project reached through a linked path', () => {
    const alias = path.join(base, 'alias')
    fs.symlinkSync(project, alias, 'dir')
    expect(read(alias, 'docs/a.md').content).toBe('inside')
    expect(() => read(alias, '../secret/key.txt')).toThrow(OUTSIDE)
  })
})
