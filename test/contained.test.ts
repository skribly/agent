/*
 * Tests for the containment helper and the task STATE.md files built on it, on a temporary folder: segments that
 * climb or carry a separator are refused, a link anywhere on the path is refused (to a folder outside or to a file),
 * a file where a folder is expected is refused, a write is exclusive and a replace goes through a rename, a read
 * keeps its size limit, a removal takes the whole folder, and a missing path is simply not there.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ensureDir,
  inside,
  readInside,
  removeInside,
  replaceFile,
  segmentOk,
  writeNew
} from '../src/main/services/contained'
import { readTaskState, readTaskText, removeTaskPart, writeTaskState } from '../src/main/services/task-state-file'

let base = ''
let outside = ''
const fresh = (): string => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-contained-'))
  outside = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-outside-'))
  return base
}

afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true })
  fs.rmSync(outside, { recursive: true, force: true })
})

describe('segmentOk', () => {
  it('takes plain names and refuses climbing, separators and drive letters', () => {
    expect(['a', 'STATE.md', '.hidden', 'a b'].map(segmentOk)).toEqual([true, true, true, true])
    expect(['', '.', '..', 'a/b', 'a\\b', 'C:x', 'a\0b'].map(segmentOk)).toEqual(Array(7).fill(false))
  })
})

describe('inside', () => {
  it('finds a folder and a file, and answers undefined for a missing one', () => {
    const dir = fresh()
    fs.mkdirSync(path.join(dir, 'a'))
    fs.writeFileSync(path.join(dir, 'a', 'f.txt'), 'x')
    expect(inside(dir, ['a'], 'dir')).toBe(path.join(dir, 'a'))
    expect(inside(dir, ['a', 'f.txt'], 'file')).toBe(path.join(dir, 'a', 'f.txt'))
    expect(inside(dir, ['a', 'none'], 'file')).toBeUndefined()
    expect(inside(path.join(dir, 'gone'), ['a'], 'dir')).toBeUndefined()
  })

  it('refuses a climbing segment, a link and the wrong kind', () => {
    const dir = fresh()
    fs.writeFileSync(path.join(dir, 'file'), 'x')
    fs.symlinkSync(outside, path.join(dir, 'out'), 'junction')
    fs.writeFileSync(path.join(outside, 'secret'), 'no')
    fs.symlinkSync(path.join(outside, 'secret'), path.join(dir, 'link.txt'))
    expect(() => inside(dir, ['..', 'x'], 'dir')).toThrow(/Odmowa/)
    expect(() => inside(dir, ['out', 'secret'], 'file')).toThrow(/Odmowa/)
    expect(() => inside(dir, ['link.txt'], 'file')).toThrow(/Odmowa/)
    expect(() => inside(dir, ['file'], 'dir')).toThrow(/Odmowa/)
    expect(() => inside(dir, ['file', 'x'], 'file')).toThrow(/Odmowa/)
  })
})

describe('writing, reading and removing', () => {
  it('creates folders, writes once, replaces by rename and reads within the limit', () => {
    const dir = fresh()
    expect(ensureDir(dir, ['x', 'y'])).toBe(path.join(dir, 'x', 'y'))
    writeNew(dir, ['x', 'y', 'a.txt'], 'one')
    expect(() => writeNew(dir, ['x', 'y', 'a.txt'], 'two')).toThrow(/EEXIST/)
    replaceFile(dir, ['x', 'y', 'a.txt'], 'three')
    expect(readInside(dir, ['x', 'y', 'a.txt'], 100)?.toString()).toBe('three')
    expect(fs.readdirSync(path.join(dir, 'x', 'y'))).toEqual(['a.txt'])
    expect(() => readInside(dir, ['x', 'y', 'a.txt'], 2)).toThrow(/za duży/)
  })

  it('refuses to create through a link and removes a whole folder', () => {
    const dir = fresh()
    fs.symlinkSync(outside, path.join(dir, 'out'), 'junction')
    expect(() => ensureDir(dir, ['out', 'new'])).toThrow(/Odmowa/)
    expect(fs.existsSync(path.join(outside, 'new'))).toBe(false)
    writeNew(dir, ['gone', 'a.txt'], 'x')
    expect(removeInside(dir, ['gone'])).toBe(true)
    expect(fs.existsSync(path.join(dir, 'gone'))).toBe(false)
    expect(removeInside(dir, ['gone'])).toBe(false)
  })
})

describe('task STATE.md files', () => {
  it('reads nothing before a write, then the written text, and removes a part', () => {
    const project = fresh()
    const task = path.join(project, '.tasks', 'T1')
    expect(readTaskState(project, task)).toBe('')
    writeTaskState(project, task, '# State\n')
    expect(readTaskState(project, task)).toBe('# State\n')
    expect(readTaskText(project, task, 'STATE.md')).toBe('# State\n')
    expect(readTaskText(project, task, 'NEWS.md')).toBeUndefined()
    removeTaskPart(project, task, 'STATE.md')
    expect(readTaskState(project, task)).toBe('')
  })

  it('refuses a STATE.md that is a link out of the project', () => {
    const project = fresh()
    const task = path.join(project, '.tasks', 'T2')
    fs.mkdirSync(task, { recursive: true })
    fs.writeFileSync(path.join(outside, 'STATE.md'), 'outside')
    fs.symlinkSync(path.join(outside, 'STATE.md'), path.join(task, 'STATE.md'))
    expect(() => readTaskState(project, task)).toThrow(/Odmowa/)
    expect(() => writeTaskState(project, task, 'x')).toThrow(/Odmowa/)
    expect(fs.readFileSync(path.join(outside, 'STATE.md'), 'utf8')).toBe('outside')
  })
})
