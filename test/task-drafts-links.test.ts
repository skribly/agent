/*
 * Tests that the drafts of a task are never read, written or removed through a symbolic link: a `drafts` folder of
 * a cloned repository that links outside the project shows nothing and takes no draft, a draft file that links to a
 * file outside is neither shown nor deleted, and a plain task folder still keeps its drafts.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

let root = ''
vi.mock('../src/main/services/projects', () => ({ getProject: () => ({ id: 'p1', name: 'Demo', path: root }) }))
vi.mock('../src/main/services/tasks', () => ({
  taskDir: (projectPath: string, key: string) => path.join(projectPath, '.skribly', 'tasks', key)
}))

const { removeTaskDraft, saveTaskDraft, taskDrafts } = await import('../src/main/services/task-drafts')

const fresh = (): { task: string; outside: string } => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'drafts-links-'))
  root = path.join(base, 'project')
  const task = path.join(root, '.skribly', 'tasks', 'SKR-1')
  const outside = path.join(base, 'outside')
  fs.mkdirSync(task, { recursive: true })
  fs.mkdirSync(outside)
  return { task, outside }
}

describe('task drafts', () => {
  it('saves, reads and removes a draft in a plain task folder', () => {
    fresh()
    expect(saveTaskDraft({ projectId: 'p1', key: 'SKR-1', kind: 'comment', text: 'Done.' })).toEqual([
      expect.objectContaining({ kind: 'comment', text: 'Done.' })
    ])
    expect(removeTaskDraft({ projectId: 'p1', key: 'SKR-1', kind: 'comment' })).toEqual([])
  })

  it('takes no draft into a drafts folder that links outside the project', () => {
    const { task, outside } = fresh()
    fs.writeFileSync(path.join(outside, 'comment.md'), 'outside')
    fs.symlinkSync(outside, path.join(task, 'drafts'))
    expect(taskDrafts('SKR-1', 'p1')).toEqual([])
    expect(() => saveTaskDraft({ projectId: 'p1', key: 'SKR-1', kind: 'estimate', text: 'x' })).toThrow(/dowiązanie/)
    expect(fs.readdirSync(outside)).toEqual(['comment.md'])
  })

  it('neither shows nor deletes a draft that links to a file outside', () => {
    const { task, outside } = fresh()
    const secret = path.join(outside, 'secret.txt')
    fs.writeFileSync(secret, 'secret')
    fs.mkdirSync(path.join(task, 'drafts'))
    fs.symlinkSync(secret, path.join(task, 'drafts', 'comment.md'))
    expect(taskDrafts('SKR-1', 'p1')).toEqual([])
    expect(() => removeTaskDraft({ projectId: 'p1', key: 'SKR-1', kind: 'comment' })).toThrow(/dowiązanie/)
    expect(fs.readFileSync(secret, 'utf8')).toBe('secret')
  })
})
