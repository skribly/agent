/*
 * Tests that installing the "skribly" skill into a project never writes through a symbolic link: a linked skill
 * folder or a SKILL.md that is a dangling link to a file outside is refused, and a plain project gets both copies.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

let root = ''
vi.mock('../src/main/services/projects', () => ({ getProject: () => ({ id: 'p1', name: 'Demo', path: root }) }))

const { SKRIBLY_SKILL, installSkriblySkill } = await import('../src/main/services/skribly-skill')

const fresh = (): { project: string; outside: string } => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-links-'))
  const project = path.join(base, 'project')
  const outside = path.join(base, 'outside')
  fs.mkdirSync(project)
  fs.mkdirSync(outside)
  return { project, outside }
}

describe('installSkriblySkill', () => {
  it('writes both copies into a plain project', () => {
    const { project } = fresh()
    root = project
    expect(installSkriblySkill('p1')).toHaveLength(2)
    expect(fs.readFileSync(path.join(project, '.agents/skills/skribly/SKILL.md'), 'utf8')).toBe(SKRIBLY_SKILL)
  })

  it('refuses a skills folder that links outside the project', () => {
    const { project, outside } = fresh()
    fs.mkdirSync(path.join(project, '.claude'))
    fs.symlinkSync(outside, path.join(project, '.claude', 'skills'))
    root = project
    expect(() => installSkriblySkill('p1')).toThrow(/dowiązanie/)
    expect(fs.readdirSync(outside)).toEqual([])
  })

  it('refuses a SKILL.md that is a dangling link to a file outside', () => {
    const { project, outside } = fresh()
    fs.mkdirSync(path.join(project, '.claude/skills/skribly'), { recursive: true })
    fs.symlinkSync(path.join(outside, 'planted'), path.join(project, '.claude/skills/skribly/SKILL.md'))
    root = project
    expect(() => installSkriblySkill('p1')).toThrow(/dowiązanie/)
    expect(fs.existsSync(path.join(outside, 'planted'))).toBe(false)
  })
})
