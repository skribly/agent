/*
 * The Agent's copy of the shared demo cast (src/renderer/src/lib/demo-cast.json) against core's cast, and the demo
 * mode of src/renderer/src/lib/mock.ts on it. With a core checkout at $SKRIBLY_CORE or ../skriblyCore,
 * scripts/demo-cast.mjs --check must pass; a clone without core skips only that case. The rest always runs: the copy
 * keeps the rules of the cast (fictional people on the reserved .test domain, both languages, leads and members who
 * exist), and the tasks, comments, commits, issues, tracker projects and labels of the demo name only the people,
 * projects and labels of the cast, in Polish and, with ?lang=en, in English.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { castSourceOf, coreDir, readCopy, root } from '../scripts/demo-cast.mjs'
import { CAST_LABELS, CAST_PEOPLE, CAST_PROJECTS, castHandle, castPerson } from '../src/renderer/src/lib/mock-cast'
import type { Api } from '../src/shared/types'

const core = coreDir([], process.env)
const hasCore = fs.existsSync(castSourceOf(core))

const names = new Set(CAST_PEOPLE.map((p) => p.name))
const emails = new Set(CAST_PEOPLE.map((p) => p.email))
const handles = new Set(CAST_PEOPLE.map((p) => castHandle(p.key)))

async function demoApi(search: string): Promise<Api> {
  vi.resetModules()
  vi.stubGlobal('location', { search })
  vi.stubGlobal('window', {})
  return (await import('../src/renderer/src/lib/mock')).mockApi
}

afterEach(() => vi.unstubAllGlobals())

describe('the copy of the demo cast', () => {
  it.skipIf(!hasCore)('is the cast of core', () => {
    const out = execFileSync(process.execPath, [path.join(root, 'scripts/demo-cast.mjs'), '--check', '--core', core], {
      encoding: 'utf8'
    })
    expect(out).toMatch(/matches core/)
  })

  it('keeps the rules of the cast', () => {
    const copy = readCopy()
    expect(copy.people).toHaveLength(8)
    for (const person of CAST_PEOPLE) {
      expect(person.email).toMatch(/^[a-z]+\.[a-z]+@demo\.skribly\.test$/)
      expect(person.initials).toBe(
        person.name
          .split(' ')
          .map((w) => w[0])
          .join('')
      )
    }
    for (const project of CAST_PROJECTS) {
      expect(project.name.pl && project.name.en).toBeTruthy()
      expect(project.members).toContain(project.lead)
      for (const member of project.members) expect(castPerson(member).key).toBe(member)
    }
    for (const label of CAST_LABELS) expect(label.name.pl && label.name.en).toBeTruthy()
    expect(new Set(copy.people.map((p: { id: string }) => p.id)).size).toBe(8)
  })
})

describe('the demo mode on the cast', () => {
  it('assigns and comments tasks only by cast people, in cast projects with cast labels', async () => {
    const api = await demoApi('')
    const tasks = await api.tasksMine()
    const projectNames = new Set(CAST_PROJECTS.map((p) => p.name.pl))
    const labelNames = new Set(CAST_LABELS.map((l) => l.name.pl))
    expect(tasks.length).toBeGreaterThan(5)
    for (const task of tasks) {
      expect(names).toContain(task.assignee)
      expect(projectNames).toContain(task.project)
      for (const label of task.labels) expect(labelNames).toContain(label)
    }
    const details = await Promise.all(tasks.map((t) => api.taskGet(t.trackerId, t.key)))
    for (const comment of details.flatMap((d) => d.comments ?? [])) expect(names).toContain(comment.author)
    const accounts = await api.trackersList()
    for (const account of accounts) expect(new URL(account.url).hostname).toMatch(/\.demo\.skribly\.test$/)
  })

  it('writes commits, issues and project labels by the cast', async () => {
    const api = await demoApi('')
    const projects = await api.projectsList()
    const logs = await Promise.all(projects.map((p) => api.gitLog(p.id, 400)))
    for (const commit of logs.flat()) {
      expect(names).toContain(commit.author)
      expect(emails).toContain(commit.email)
    }
    for (const issue of await api.ghIssueList('demo-web', 'all')) {
      expect(handles).toContain(issue.author)
      for (const comment of issue.comments ?? []) expect(handles).toContain(comment.author)
    }
    const labelled = projects.filter((p) => p.config.labels?.defs.length)
    expect(labelled.length).toBeGreaterThan(0)
    for (const project of labelled) {
      expect(project.config.labels?.defs.map((d) => [d.id, d.name, d.color])).toEqual(
        CAST_LABELS.map((l) => [l.key, l.name.pl, l.tone])
      )
      for (const ids of Object.values(project.config.labels?.items ?? {}))
        for (const id of ids) expect(CAST_LABELS.map((l) => l.key)).toContain(id)
    }
  })

  it('shows the English names of the cast in an English demo', async () => {
    const api = await demoApi('?lang=en')
    const tasks = await api.tasksMine()
    expect(new Set(tasks.map((t) => t.project))).toEqual(new Set(['Website refresh', 'Mobile app']))
    expect(tasks.find((t) => t.key === 'WEB-150')?.labels).toEqual(['Accessibility', 'Urgent'])
    const projects = await api.trackerProjects('trk-redmine')
    expect(projects.map((p) => p.name)).toEqual(['Mobile app', 'Team handbook'])
  })
})
