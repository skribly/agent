/*
 * Tests that the list and the TASK.md of a task are never written through a symbolic link: a cloned repository whose
 * `attachments.json` links to a file outside keeps that file untouched when the person adds a file (the link is
 * replaced by the real list), and a TASK.md that is a link does not get an attachments section written into its
 * target.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { addUserFiles, readTaskFiles, refreshTaskMarkdown } from '../src/main/services/task-files'

const fresh = (): { dir: string; outside: string } => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'task-files-links-'))
  const dir = path.join(base, 'project', '.skribly', 'tasks', 'SKR-1')
  const outside = path.join(base, 'outside')
  fs.mkdirSync(dir, { recursive: true })
  fs.mkdirSync(outside)
  return { dir, outside }
}

describe('task files and links', () => {
  it('replaces a linked attachments.json instead of writing into its target', () => {
    const { dir, outside } = fresh()
    const target = path.join(outside, 'profile')
    fs.writeFileSync(target, 'export PATH=/usr/bin\n')
    fs.symlinkSync(target, path.join(dir, 'attachments.json'))
    const note = path.join(outside, 'note.txt')
    fs.writeFileSync(note, 'hello')
    expect(readTaskFiles(dir)).toEqual([])
    const { files } = addUserFiles(dir, [note])
    expect(files.map((f) => f.rel)).toEqual(['attachments/user/note.txt'])
    expect(fs.readFileSync(target, 'utf8')).toBe('export PATH=/usr/bin\n')
    expect(fs.lstatSync(path.join(dir, 'attachments.json')).isSymbolicLink()).toBe(false)
  })

  it('leaves the target of a linked TASK.md alone', () => {
    const { dir, outside } = fresh()
    const note = path.join(outside, 'note.txt')
    fs.writeFileSync(note, 'hello')
    addUserFiles(dir, [note])
    const target = path.join(outside, 'README.md')
    fs.writeFileSync(target, '# Mine\n')
    fs.symlinkSync(target, path.join(dir, 'TASK.md'))
    refreshTaskMarkdown(dir, '.skribly/tasks/SKR-1')
    expect(fs.readFileSync(target, 'utf8')).toBe('# Mine\n')
  })
})
