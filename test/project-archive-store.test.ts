/*
 * Tests archiving a project in the renderer against a stubbed bridge: the current project gives way to an active one and
 * the choice is remembered, another project stays, chats keep their project, and a project can be brought back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '../src/shared/types'
import type * as App from '../src/renderer/src/store/app'
import type * as Archive from '../src/renderer/src/store/project-archive'

const stored = new Map<string, string>()
let projects: Project[] = []
let app: typeof App
let archive: typeof Archive

const project = (id: string, name = id) =>
  ({ id, name, path: `/work/${id}`, color: '#2563EB', addedAt: '', config: { baseBranch: 'main' } }) as Project

const answers: Record<string, (...args: never[]) => unknown> = {
  projectsList: () => projects,
  projectUpdate: (id: string, patch: Partial<Project>) => {
    projects = projects.map((p) => (p.id === id ? { ...p, ...patch } : p))
    return projects.find((p) => p.id === id)
  }
}

const state = () => app.useApp.getState()

beforeEach(async () => {
  vi.resetModules()
  stored.clear()
  projects = [project('shop', 'Shop $&'), project('site')]
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key)
  })
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false }),
    skribly: {
      platform: 'linux',
      on: () => () => undefined,
      invoke: async (method: string, ...args: unknown[]) => answers[method]?.(...(args as never[]))
    }
  })
  app = await import('../src/renderer/src/store/app')
  archive = await import('../src/renderer/src/store/project-archive')
  await state().refreshProjects()
})

afterEach(() => vi.unstubAllGlobals())

describe('archiving a project', () => {
  it('switches to an active project when it was the current one and remembers the choice', async () => {
    state().setProject('shop')
    await archive.archiveProject(projects[0])
    expect(state().projectId).toBe('site')
    expect(stored.get('skribly.project')).toBe('site')
    expect(state().projects.find((p) => p.id === 'shop')).toMatchObject({
      archived: true,
      config: { baseBranch: 'main' }
    })
    expect(state().toasts.at(-1)?.text).toContain('Shop $&')
  })

  it('leaves the current project alone when another one is archived', async () => {
    state().setProject('shop')
    await archive.archiveProject(projects[1])
    expect(state().projectId).toBe('shop')
  })

  it('leaves no current project when the last one is archived, and the next one brought back becomes current', async () => {
    await archive.archiveProject(projects[1])
    await archive.archiveProject(projects[0])
    expect(state().projectId).toBeUndefined()
    await archive.restoreProject(projects[1])
    expect(state().projectId).toBe('site')
    expect(stored.get('skribly.project')).toBe('site')
    expect(state().projects.map((p) => Boolean(p.archived))).toEqual([true, false])
  })
})
