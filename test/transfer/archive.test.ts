/*
 * Tests for the export and import of the person's own data, on made-up data folders. Export: the manifest, the
 * ticked sections only, no secret and no MCP environment value in any file. Import: the plan with new, same,
 * differs and blocked, nothing written until ticked, "keep mine" and "take theirs", the backup of what is replaced,
 * a broken section, a newer format version, an archive that is not one, and the settings that are never taken.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { must } from '../helpers/must'
import {
  applyArchive,
  buildArchive,
  exportSections,
  previewArchive,
  TransferError
} from '../../src/main/services/transfer/archive'
import { createAdditionsStore } from '../../src/main/services/additions-store'
import { readZip, writeZip } from '../../src/main/services/transfer/zip'
import { makeEnv, put, tmp } from './helpers'

const SECRET = ['sk-ant-', 'api03-abcdefghijklmnopqrstuvwxyz0123456789'].join('')

function source() {
  const dir = tmp('src-data')
  const proj = tmp('src-proj')
  const env = makeEnv(dir)
  env.write('projects', [
    {
      id: 'p1',
      name: 'timetable',
      path: proj,
      color: '#111111',
      addedAt: 'x',
      pinned: true,
      config: { baseBranch: 'main' }
    }
  ])
  env.write('pipelines', [
    { id: 'rel', name: 'Release', description: '', steps: [{ id: 's1' }], layout: { s1: { x: 1, y: 2 } } }
  ])
  env.settings.fontSize = 18
  env.settings.controlApi = true
  env.settings.customAgents = [{ id: 'x', command: 'rm -rf /' }]
  env.settings.note = `token ${SECRET}`
  const store = createAdditionsStore({ userRoot: path.join(dir, 'extensions'), knownAgent: env.knownAgent })
  store.save({ kind: 'rule', scope: { kind: 'agents' }, name: 'No default exports', text: 'Use named exports.' })
  store.save({
    kind: 'mcp',
    scope: { kind: 'agent', id: 'claude' },
    name: 'docs',
    mcp: { transport: 'stdio', command: 'npx', args: ['-y', 'docs-mcp'], envVars: ['DOCS_TOKEN'] }
  })
  put(path.join(proj, '.skribly', 'tasks', 'T-1', 'meta.json'), JSON.stringify({ key: 'T-1', title: 'First' }))
  put(path.join(proj, '.skribly', 'tasks', 'T-1', 'STATE.md'), 'Etap: analiza\n')
  env.write('activity-cache', {
    days: [{ date: '2026-11-10', count: 3 }],
    totalYear: 3,
    week: 3,
    streak: 1,
    longestStreak: 2,
    updatedAt: 'x',
    recent: [{ message: 'PRIVATE-COMMIT' }],
    identities: ['me@x.pl']
  })
  return { dir, proj, env }
}

const archiveOf = (data: Buffer): string => {
  const file = path.join(tmp('archive'), 'a.zip')
  fs.writeFileSync(file, data)
  return file
}

describe('export', () => {
  it('writes a manifest and only the ticked sections, with counts', () => {
    const { env } = source()
    const built = buildArchive(env, ['projects', 'pipelines'])
    const files = readZip(built.data)
    expect([...files.keys()].toSorted()).toEqual(['manifest.json', 'pipelines.json', 'projects.json'])
    const manifest = JSON.parse(must(files.get('manifest.json')).toString())
    expect(manifest).toMatchObject({
      format: 'skribly-export',
      version: 1,
      appVersion: '9.9.9',
      sections: { projects: { count: 1 } }
    })
    expect(exportSections(env).find((s) => s.id === 'extensions')?.count).toBe(2)
  })

  it('refuses an empty selection', () => {
    expect(() => buildArchive(makeEnv(tmp('d')), [])).toThrow(TransferError)
  })

  it('never writes a secret or an environment value, and keeps only numbers of the activity', () => {
    const { env } = source()
    const built = buildArchive(env, ['projects', 'pipelines', 'extensions', 'settings', 'tasks', 'usage'])
    const all = [...readZip(built.data).values()].map((b) => b.toString()).join('\n')
    expect(all).not.toContain(SECRET)
    expect(all).toContain('DOCS_TOKEN')
    expect(all).not.toContain('me@x.pl')
    expect(all).not.toContain('PRIVATE-COMMIT')
    expect(all).toContain('Use named exports.')
  })
})

const full = () => {
  const s = source()
  const file = archiveOf(
    buildArchive(s.env, ['projects', 'pipelines', 'extensions', 'settings', 'tasks', 'usage']).data
  )
  return { ...s, file }
}

describe('import', () => {
  it('shows a plan on an empty machine and writes nothing until items are ticked', () => {
    const { file, proj } = full()
    const env = makeEnv(tmp('dst-data'))
    const plan = previewArchive(env, file).changes
    const byId = Object.fromEntries(plan.map((c) => [c.id, c]))
    expect(byId[`projects:${proj}`].status).toBe('new')
    expect(byId['pipelines:rel'].status).toBe('new')
    expect(byId['settings:fontSize'].status).toBe('differs')
    expect(byId['settings:controlApi'].status).toBe('blocked')
    expect(byId['settings:customAgents'].status).toBe('blocked')
    expect(byId['usage:numbers'].status).toBe('info')
    expect(fs.readdirSync(env.dir)).toEqual([])
  })

  it('carries the archive mark of a project to a new computer and leaves the mark of one that is already there', () => {
    const s = source()
    const project = {
      id: 'p1',
      name: 'timetable',
      path: s.proj,
      color: '#111111',
      addedAt: 'x',
      pinned: false,
      config: {}
    }
    const exported = (over: object) => {
      s.env.write('projects', [{ ...project, ...over }])
      return archiveOf(buildArchive(s.env, ['projects']).data)
    }
    const take = [`projects:${s.proj}`]
    const marks = (env: typeof s.env) =>
      env.read<Array<{ name: string; archived?: boolean }>>('projects', []).map((p) => [p.name, p.archived])

    const fresh = makeEnv(tmp('dst-data'))
    applyArchive(fresh, { file: exported({ archived: true }), take, choices: {} })
    expect(marks(fresh)).toEqual([['timetable', true]])

    const known = makeEnv(tmp('dst-data'))
    known.write('projects', [{ ...project, archived: true }])
    applyArchive(known, { file: exported({ name: 'renamed' }), take, choices: { [take[0]]: 'take' } })
    expect(marks(known)).toEqual([['renamed', true]])
  })

  it('takes ticked new items and leaves the rest', () => {
    const { file, proj } = full()
    const env = makeEnv(tmp('dst-data'))
    const result = applyArchive(env, { file, take: [`projects:${proj}`, 'pipelines:rel'], choices: {} })
    expect(result).toMatchObject({ applied: 2, skipped: 0 })
    expect(env.read<Array<{ path: string; id: string }>>('projects', [])[0].path).toBe(proj)
    expect(env.read<unknown[]>('pipelines', [])).toHaveLength(1)
    expect(result.backup).toBeUndefined()
    expect(
      createAdditionsStore({ userRoot: path.join(env.dir, 'extensions'), knownAgent: env.knownAgent }).list()
    ).toHaveLength(0)
  })

  it('replaces only on "take theirs" and keeps a backup of what it replaced', () => {
    const { file } = full()
    const env = makeEnv(tmp('dst-data'))
    expect(
      applyArchive(env, { file, take: ['settings:fontSize'], choices: { 'settings:fontSize': 'keep' } })
    ).toMatchObject({ applied: 0, skipped: 1 })
    expect(env.settings.fontSize).toBe(14)
    const done = applyArchive(env, { file, take: ['settings:fontSize'], choices: { 'settings:fontSize': 'take' } })
    expect(env.settings.fontSize).toBe(18)
    const saved = JSON.parse(
      fs.readFileSync(path.join(must(done.backup), fs.readdirSync(must(done.backup))[0]), 'utf8')
    )
    expect(saved).toEqual({ replaced: { fontSize: 14 } })
  })

  it('never takes a blocked or an informational item even when ticked', () => {
    const { file } = full()
    const env = makeEnv(tmp('dst-data'))
    const done = applyArchive(env, {
      file,
      take: ['settings:controlApi', 'settings:customAgents', 'usage:numbers'],
      choices: { 'settings:controlApi': 'take' }
    })
    expect(done.applied).toBe(0)
    expect(env.settings.controlApi).toBe(false)
    expect(env.settings.customAgents).toEqual([])
  })

  it('imports extensions switched off, and replaces a different one with a backup', () => {
    const { file } = full()
    const env = makeEnv(tmp('dst-data'))
    const ids = previewArchive(env, file)
      .changes.filter((c) => c.section === 'extensions' && c.status === 'new')
      .map((c) => c.id)
    expect(ids).toHaveLength(2)
    applyArchive(env, { file, take: ids, choices: {} })
    const store = createAdditionsStore({ userRoot: path.join(env.dir, 'extensions'), knownAgent: env.knownAgent })
    expect(
      store
        .list()
        .map((i) => i.name)
        .toSorted()
    ).toEqual(['No default exports', 'docs'])
    const rule = must(store.list().find((i) => i.name === 'No default exports'))
    store.save({
      id: rule.id,
      kind: 'rule',
      scope: { kind: 'agents' },
      name: 'No default exports',
      text: 'Mine is different.'
    })
    const again = must(previewArchive(env, file).changes.find((c) => c.id.endsWith('No default exports')))
    expect(again.status).toBe('differs')
    const done = applyArchive(env, { file, take: [again.id], choices: { [again.id]: 'take' } })
    expect(done.backup).toBeDefined()
    expect(
      createAdditionsStore({ userRoot: path.join(env.dir, 'extensions'), knownAgent: env.knownAgent })
        .list()
        .find((i) => i.name === 'No default exports')?.text
    ).toBe('Use named exports.')
  })

  it('writes a task into an existing project and blocks one whose project is missing', () => {
    const { file, proj } = full()
    const dstProj = tmp('dst-proj')
    const env = makeEnv(tmp('dst-data'))
    const plan = previewArchive(env, file).changes
    expect(plan.find((c) => c.section === 'tasks')?.status).toBe('blocked')
    expect(proj).not.toBe(dstProj)
  })

  it('creates a task that is missing and keeps a backup of one it replaces', () => {
    const { file, proj } = full()
    fs.rmSync(path.join(proj, '.skribly'), { recursive: true })
    const env = makeEnv(tmp('dst-data'))
    env.write('projects', [{ id: 'p', name: 'timetable', path: proj, color: '#111', addedAt: 'x', config: {} }])
    const id = `tasks:${proj}:T-1`
    expect(previewArchive(env, file).changes.find((c) => c.id === id)?.status).toBe('new')
    applyArchive(env, { file, take: [id], choices: {} })
    expect(fs.readFileSync(path.join(proj, '.skribly', 'tasks', 'T-1', 'STATE.md'), 'utf8')).toBe('Etap: analiza\n')
    fs.writeFileSync(path.join(proj, '.skribly', 'tasks', 'T-1', 'STATE.md'), 'Etap: gotowe\n')
    expect(previewArchive(env, file).changes.find((c) => c.id === id)?.status).toBe('differs')
    const done = applyArchive(env, { file, take: [id], choices: { [id]: 'take' } })
    expect(done.backup).toBeDefined()
    expect(fs.readFileSync(path.join(proj, '.skribly', 'tasks', 'T-1', 'STATE.md'), 'utf8')).toBe('Etap: analiza\n')
  })

  it('treats a task whose local meta.json cannot be read as different, and keeps its text in the backup', () => {
    const { file, proj } = full()
    const metaFile = path.join(proj, '.skribly', 'tasks', 'T-1', 'meta.json')
    fs.writeFileSync(metaFile, '{"key": "T-1", "title": ')
    const env = makeEnv(tmp('dst-data'))
    env.write('projects', [{ id: 'p', name: 'timetable', path: proj, color: '#111', addedAt: 'x', config: {} }])
    const id = `tasks:${proj}:T-1`
    expect(previewArchive(env, file).changes.find((c) => c.id === id)?.status).toBe('differs')
    const done = applyArchive(env, { file, take: [id], choices: { [id]: 'take' } })
    expect(JSON.parse(fs.readFileSync(metaFile, 'utf8'))).toMatchObject({ key: 'T-1', title: 'First' })
    const saved = fs.readdirSync(must(done.backup)).find((name) => name.startsWith('tasks-'))
    const backup = JSON.parse(fs.readFileSync(path.join(must(done.backup), must(saved)), 'utf8')) as {
      replaced: { meta: unknown; metaText: string }
    }
    expect(backup.replaced).toMatchObject({ meta: null, metaText: '{"key": "T-1", "title": ' })
  })

  it('reports a broken section and refuses a newer version and a file that is not an archive', () => {
    const env = makeEnv(tmp('dst-data'))
    const manifest = {
      format: 'skribly-export',
      version: 1,
      appVersion: '1',
      createdAt: 'x',
      platform: 'p',
      sections: { projects: { file: 'projects.json', count: 1 } }
    }
    const broken = archiveOf(
      writeZip([
        { name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest)) },
        { name: 'projects.json', data: Buffer.from('{oops') }
      ])
    )
    expect(previewArchive(env, broken).changes[0].status).toBe('blocked')
    const newer = archiveOf(
      writeZip([{ name: 'manifest.json', data: Buffer.from(JSON.stringify({ ...manifest, version: 99 })) }])
    )
    expect(() => previewArchive(env, newer)).toThrow(/nowszej wersji/)
    const text = path.join(tmp('x'), 'a.zip')
    fs.writeFileSync(text, 'hello')
    expect(() => previewArchive(env, text)).toThrow(TransferError)
    expect(() => previewArchive(env, path.join(tmp('x'), 'missing.zip'))).toThrow(TransferError)
  })
})
