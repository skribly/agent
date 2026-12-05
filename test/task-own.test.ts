/*
 * Tests the person's own additions to a task: cleaning and filtering own labels, the store of labels, and editing the
 * title and description of a task made in Skribly (never of a tracker task, and never through a planted link).
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanLabels, hasLabel, labelCounts, labelKey, MAX_LABELS } from '../src/shared/task-labels'
import { localTaskText, taskDir, taskMarkdown } from '../src/main/services/tasks'

let root = ''
const store = vi.hoisted(() => ({ data: {} as Record<string, unknown> }))
vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/store', () => ({
  readJson: (name: string, fallback: unknown) => store.data[name] ?? fallback,
  writeJson: (name: string, value: unknown) => ((store.data[name] = value), value)
}))
vi.mock('../src/main/services/projects', () => ({
  getProject: () => ({ id: 'p', path: root }),
  listProjects: () => [{ id: 'p', path: root }]
}))
vi.mock('../src/main/services/git', () => ({
  excludeLocally: vi.fn<(...args: unknown[]) => unknown>(),
  git: vi.fn<(...args: unknown[]) => unknown>(),
  status: vi.fn<(...args: unknown[]) => unknown>()
}))
vi.mock('../src/main/services/pty', () => ({ createTerminal: vi.fn<(...args: unknown[]) => unknown>() }))

describe('own labels', () => {
  it('cleans what is typed', () => {
    expect(cleanLabels(' pilne, Pilne ,  ,klient   A ')).toEqual(['pilne', 'klient A'])
    expect(cleanLabels(Array.from({ length: 30 }, (_, i) => `l${i}`))).toHaveLength(MAX_LABELS)
    expect(cleanLabels('x'.repeat(60))[0]).toHaveLength(24)
  })

  it('filters a list and counts labels', () => {
    const all = { [labelKey('t', 'A-1')]: ['pilne'], [labelKey('local', 'W-1')]: ['Pilne', 'dom'] }
    expect(hasLabel(all, 't', 'A-1', 'PILNE')).toBe(true)
    expect(hasLabel(all, 't', 'A-2', 'pilne')).toBe(false)
    expect(hasLabel(all, 't', 'A-2', '')).toBe(true)
    expect(labelCounts(all)).toEqual([
      { label: 'pilne', count: 2 },
      { label: 'dom', count: 1 }
    ])
  })

  it('is stored in the data folder, per tracker and key, and a task with no labels has no entry', async () => {
    const { setTaskLabels, taskLabels } = await import('../src/main/services/task-labels')
    setTaskLabels('t', 'A-1', ['pilne', 'Pilne', 'dom'])
    expect(taskLabels()).toEqual({ 't:A-1': ['pilne', 'dom'] })
    setTaskLabels('t', 'A-1', [])
    expect(taskLabels()).toEqual({})
  })
})

const make = (trackerId: string) => {
  const dir = taskDir(root, 'W-1')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'TASK.md'),
    taskMarkdown({
      key: 'W-1',
      trackerId,
      trackerKind: 'local',
      title: 'Stary tytuł',
      status: 'Nowe',
      url: '',
      updated: '2026-11-10T10:00:00.000Z',
      labels: [],
      description: 'Stary opis'
    })
  )
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ key: 'W-1', title: 'Stary tytuł', trackerId }))
  return dir
}

describe('localTaskText', () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-own-'))
  })
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

  it('reads, then rewrites the title and the description and keeps the rest of the file', () => {
    const dir = make('local')
    expect(localTaskText({ projectId: 'p', key: 'W-1' })).toEqual({ title: 'Stary tytuł', description: 'Stary opis' })
    const out = localTaskText({ projectId: 'p', key: 'W-1', title: 'Nowy tytuł', description: 'Nowy opis\n\n- punkt' })
    expect(out.title).toBe('Nowy tytuł')
    const file = fs.readFileSync(path.join(dir, 'TASK.md'), 'utf8')
    expect(file.split('\n')[0]).toBe('# W-1 — Nowy tytuł')
    expect(file).toContain('Nowy opis')
    expect(file).not.toContain('Stary opis')
    expect(file).toContain('- Tracker: local')
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')).title).toBe('Nowy tytuł')
  })

  it('refuses an empty title and a tracker task', () => {
    make('local')
    expect(() => localTaskText({ projectId: 'p', key: 'W-1', title: '  ' })).toThrow(/Tytuł/)
    fs.rmSync(taskDir(root, 'W-1'), { recursive: true })
    make('jira-1')
    expect(() => localTaskText({ projectId: 'p', key: 'W-1', title: 'x' })).toThrow(/własnym zadaniu/)
  })

  it('never writes through a planted link', () => {
    const dir = make('local')
    const target = path.join(root, 'outside.txt')
    fs.writeFileSync(target, 'keep')
    fs.rmSync(path.join(dir, 'TASK.md'))
    fs.symlinkSync(target, path.join(dir, 'TASK.md'))
    expect(() => localTaskText({ projectId: 'p', key: 'W-1', title: 'x' })).toThrow(/Odmowa/)
    expect(fs.readFileSync(target, 'utf8')).toBe('keep')
  })
})
