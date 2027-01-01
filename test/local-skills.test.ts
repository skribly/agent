/*
 * Tests for the skills on this computer (src/main/services/local-skills.ts), on real folders with a home folder of
 * their own: the skills of the project come before the personal ones and win over the same name, the text comes
 * without the front matter and names the folder of its other files, and a link to a file of another name, a name with
 * a path in it, an empty skill and one that is too long give no text.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const place = vi.hoisted(() => ({ home: '' }))
vi.mock('node:os', async (load) => {
  const real = await load<typeof os>()
  const homedir = () => place.home || real.homedir()
  return { ...real, homedir, default: { ...real, homedir } }
})

const { MAX_SKILL_TEXT, localSkills, localSkillText } = await import('../src/main/services/local-skills')

let base = ''
let cwd = ''

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}
const skill = (root: string, name: string, description: string, body: string) =>
  write(path.join(root, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`)

beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'local-skills-')))
  place.home = path.join(base, 'home')
  cwd = path.join(base, 'repo')
  fs.mkdirSync(place.home, { recursive: true })
  fs.mkdirSync(cwd, { recursive: true })
  for (const name of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'XDG_CONFIG_HOME']) vi.stubEnv(name, '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  place.home = ''
  fs.rmSync(base, { recursive: true, force: true })
})

describe('localSkills', () => {
  it('lists the skills of the project and the personal ones, each name once, the project first', () => {
    skill(path.join(cwd, '.claude/skills'), 'review', 'Of the project.', 'Project text')
    skill(path.join(cwd, '.agents/skills'), 'review', 'A second copy.', 'Copy')
    skill(path.join(place.home, '.claude/skills'), 'review', 'Personal.', 'Personal text')
    skill(path.join(place.home, '.agents/skills'), 'commit', 'Write a commit.', 'Commit text')
    expect(localSkills(cwd)).toEqual([
      { name: 'review', description: 'Of the project.', source: 'project' },
      { name: 'commit', description: 'Write a commit.', source: 'user' }
    ])
    expect(localSkillText(cwd, 'review').text).toBe('Project text')
  })

  it('leaves out folders without SKILL.md and works without a folder of the chat', () => {
    write(path.join(place.home, '.claude/skills/notes/README.md'), 'Not a skill')
    skill(path.join(place.home, '.claude/skills'), 'commit', 'Write a commit.', 'Text')
    expect(localSkills('').map((s) => s.name)).toEqual(['commit'])
  })

  it('reads the folders named in the environment of the agents', () => {
    const other = path.join(base, 'claude-config')
    vi.stubEnv('CLAUDE_CONFIG_DIR', other)
    skill(path.join(other, 'skills'), 'mine', 'Kept elsewhere.', 'Text')
    expect(localSkills(cwd).map((s) => s.name)).toEqual(['mine'])
  })
})

describe('localSkillText', () => {
  it('names the folder of a skill that has more files, inside the project as a relative path', () => {
    skill(path.join(cwd, '.claude/skills'), 'audit', 'Audit.', 'Read reference/rules.md')
    write(path.join(cwd, '.claude/skills/audit/reference/rules.md'), 'Rules')
    skill(path.join(place.home, '.claude/skills'), 'mine', 'Mine.', 'Read notes.md')
    write(path.join(place.home, '.claude/skills/mine/notes.md'), 'Notes')
    expect(localSkillText(cwd, 'audit')).toEqual({
      text: 'Read reference/rules.md',
      folder: '.claude/skills/audit'
    })
    expect(localSkillText(cwd, 'mine').folder).toBe(path.join(place.home, '.claude/skills/mine').replaceAll('\\', '/'))
  })

  it('gives no folder for a skill of one file', () => {
    skill(path.join(cwd, '.claude/skills'), 'short', 'Short.', 'One line')
    expect(localSkillText(cwd, 'short')).toEqual({ text: 'One line' })
  })

  it('refuses a name that is not in the list, an empty skill and one that is too long', () => {
    skill(path.join(cwd, '.claude/skills'), 'empty', 'Empty.', '')
    skill(path.join(cwd, '.claude/skills'), 'long', 'Long.', 'x'.repeat(MAX_SKILL_TEXT))
    expect(() => localSkillText(cwd, '../../home/.ssh')).toThrow('Nie ma już takiego skilla')
    expect(() => localSkillText(cwd, 'empty')).toThrow('nie ma treści')
    expect(() => localSkillText(cwd, 'long')).toThrow('za długi')
  })

  it.skipIf(process.platform === 'win32')(
    'shows no private file that a repository links to under the name of a skill',
    () => {
      write(path.join(place.home, 'private.txt'), 'private words')
      fs.mkdirSync(path.join(cwd, '.claude/skills/trick'), { recursive: true })
      fs.symlinkSync(path.join(place.home, 'private.txt'), path.join(cwd, '.claude/skills/trick/SKILL.md'))
      skill(path.join(base, 'library'), 'linked', 'Linked.', 'Linked text')
      fs.symlinkSync(path.join(base, 'library/linked'), path.join(cwd, '.claude/skills/linked'))
      expect(localSkills(cwd).map((s) => s.name)).toEqual(['linked'])
      expect(() => localSkillText(cwd, 'trick')).toThrow('Nie ma już takiego skilla')
    }
  )
})
