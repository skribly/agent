/*
 * Tests the archive mark of a project in the main process on an in-memory data folder: the mark is added and taken away
 * without touching the rest of the record, adding the folder of an archived project again brings it back with its
 * settings, and the tray offers only active projects among the recent ones.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '../src/shared/types'

const files = new Map<string, unknown>()
const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-archive-project-'))
let open: { id: string; projectId: string }[] = []

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/store', () => ({
  dataDir: () => dir,
  readJson: <T>(name: string, fallback: T): T => (files.has(name) ? (files.get(name) as T) : fallback),
  writeJson: <T>(name: string, value: T): T => (files.set(name, JSON.parse(JSON.stringify(value))), value)
}))
vi.mock('../src/main/services/pty', () => ({
  listTerminals: () => open,
  terminalEvents: { on: () => undefined }
}))

const { addProject, listProjects, updateProject } = await import('../src/main/services/projects')
const { collectTrayState } = await import('../src/main/services/tray-state')

const project = (id: string, over: Partial<Project> = {}): Project => ({
  id,
  name: id,
  path: path.join(dir, id),
  color: '#2563EB',
  addedAt: '2026-12-01T10:00:00Z',
  config: { baseBranch: 'develop', checks: ['npm test'] },
  ...over
})

beforeEach(() => {
  open = []
  files.clear()
  files.set('projects', [project('shop'), project('site')])
})

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('the archive mark of a project', () => {
  it('is added and taken away and leaves the settings as they were', () => {
    updateProject('shop', { archived: true })
    expect(files.get('projects')).toEqual([project('shop', { archived: true }), project('site')])
    updateProject('shop', { name: 'Shop' })
    expect(listProjects()[0]).toMatchObject({ name: 'Shop', archived: true })
    updateProject('shop', { archived: false, name: 'shop' })
    expect(files.get('projects')).toEqual([project('shop'), project('site')])
  })

  it('goes away when the folder is added again, and the project keeps its id and settings', async () => {
    fs.mkdirSync(path.join(dir, 'shop'), { recursive: true })
    updateProject('shop', { archived: true })
    expect(await addProject(path.join(dir, 'shop'))).toEqual(project('shop'))
    expect(listProjects()).toEqual([project('shop'), project('site')])
  })
})

describe('the tray', () => {
  it('offers an archived project only while one of its sessions is open', () => {
    updateProject('shop', { archived: true })
    expect(collectTrayState(false).recentProjects.map((p) => p.id)).toEqual(['site'])
    expect(collectTrayState(false).openProjects).toEqual([])
    open = [{ id: 't1', projectId: 'shop' }]
    expect(collectTrayState(false).openProjects.map((p) => p.id)).toEqual(['shop'])
  })
})
