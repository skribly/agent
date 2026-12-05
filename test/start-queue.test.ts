/*
 * Tests of the start queue rules (how many waiting items may start) and of the task drafts store (only the three fixed
 * draft files, round trip, removal).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextToStart, queueLimit, trimFinished } from '../src/shared/start-queue'
import type { QueueItem } from '../src/shared/types'
import { removeTaskDraft, saveTaskDraft, taskDrafts } from '../src/main/services/task-drafts'
import { getProject } from '../src/main/services/projects'

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/projects', () => ({ getProject: vi.fn<(...args: unknown[]) => unknown>() }))
vi.mock('../src/main/services/tasks', () => ({
  taskDir: (project: string, key: string) => `${project}/.skribly/tasks/${key}`
}))

const item = (id: string, status: QueueItem['status']): QueueItem => ({ id, label: id, status })

describe('nextToStart', () => {
  it('starts as many waiting items as there are free slots, oldest first', () => {
    const items = [item('a', 'starting'), item('b', 'waiting'), item('c', 'waiting'), item('d', 'waiting')]
    expect(nextToStart(items, 2)).toEqual(['b'])
    expect(nextToStart(items, 3)).toEqual(['b', 'c'])
  })
  it('starts nothing when every slot is taken and ignores finished items', () => {
    expect(nextToStart([item('a', 'starting'), item('b', 'waiting')], 1)).toEqual([])
    expect(nextToStart([item('a', 'done'), item('b', 'failed'), item('c', 'waiting')], 1)).toEqual(['c'])
  })
})

describe('queueLimit', () => {
  it('keeps the limit between 1 and 6 and falls back to 2', () => {
    expect(queueLimit(0)).toBe(1)
    expect(queueLimit(99)).toBe(6)
    expect(queueLimit(3.4)).toBe(3)
    expect(queueLimit('x')).toBe(2)
    expect(queueLimit(undefined)).toBe(2)
  })
})

describe('trimFinished', () => {
  it('drops the oldest finished items past the limit and keeps active ones', () => {
    const items = [item('a', 'done'), item('b', 'waiting'), item('c', 'failed'), item('d', 'done')]
    expect(trimFinished(items, 2).map((i) => i.id)).toEqual(['b', 'c', 'd'])
  })
})

describe('task drafts', () => {
  let root = ''
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'drafts-'))
    vi.mocked(getProject).mockReturnValue({ id: 'p', path: root } as never)
  })
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

  it('saves, lists and removes a draft in the task folder', () => {
    expect(taskDrafts('K-1', 'p')).toEqual([])
    const list = saveTaskDraft({ projectId: 'p', key: 'K-1', kind: 'estimate', text: 'Wycena' })
    expect(list.map((d) => d.kind)).toEqual(['estimate'])
    expect(fs.readFileSync(path.join(root, '.skribly/tasks/K-1/drafts/estimate.md'), 'utf8')).toBe('Wycena')
    expect(removeTaskDraft({ projectId: 'p', key: 'K-1', kind: 'estimate' })).toEqual([])
  })
  it('refuses an unknown kind, so no path comes from the caller', () => {
    expect(() => saveTaskDraft({ projectId: 'p', key: 'K-1', kind: '../x' as never, text: 'a' })).toThrow(
      'Nieznany rodzaj szkicu.'
    )
  })
})
