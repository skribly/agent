/*
 * Tests that the .docs skeleton is never written through a symbolic link: a cloned repository whose `.docs` folder
 * links elsewhere, or whose `.docs/COMMANDS.md` is a dangling link to a file outside it, gets no file outside the
 * project, while a plain project still gets its skeleton.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

let root = ''
vi.mock('../src/main/services/projects', () => ({ getProject: () => ({ id: 'p1', name: 'Demo', path: root }) }))
vi.mock('../src/main/services/pty', () => ({ createTerminal: async () => ({ id: 't1' }) }))
vi.mock('../src/main/services/files', () => ({ tree: async () => [] }))
vi.mock('../src/main/services/git', () => ({ isRepo: async () => false, git: async () => '' }))

const { docsGenerate } = await import('../src/main/services/docs')

const fresh = (): { project: string; outside: string } => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-links-'))
  const project = path.join(base, 'project')
  const outside = path.join(base, 'outside')
  fs.mkdirSync(project)
  fs.mkdirSync(outside)
  return { project, outside }
}

describe('the .docs skeleton', () => {
  it('writes nothing when .docs links outside the project', async () => {
    const { project, outside } = fresh()
    fs.symlinkSync(outside, path.join(project, '.docs'))
    root = project
    const result = await docsGenerate({ projectId: 'p1', agent: 'claude' })
    expect(fs.readdirSync(outside)).toEqual([])
    expect(result.created).toEqual([])
  })

  it('skips a dangling link to a file outside and writes the rest', async () => {
    const { project, outside } = fresh()
    fs.mkdirSync(path.join(project, '.docs'))
    fs.symlinkSync(path.join(outside, 'planted.sh'), path.join(project, '.docs', 'COMMANDS.md'))
    root = project
    const result = await docsGenerate({ projectId: 'p1', agent: 'claude' })
    expect(fs.existsSync(path.join(outside, 'planted.sh'))).toBe(false)
    expect(result.created.toSorted()).toEqual([
      path.join('.docs', 'ARCHITECTURE.md'),
      path.join('.docs', 'DECISIONS.md'),
      path.join('.docs', 'DEPENDENCIES.md'),
      path.join('.docs', 'README.md')
    ])
  })
})
