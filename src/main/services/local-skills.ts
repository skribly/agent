/*
 * The skills found on this computer, for the colon list of the chat composer (shared/skill-colon-expand.ts): the skill
 * folders of the agents in the folder of the chat first, then the ones in the home folder. Where a name repeats, the
 * first wins, so a skill of the project beats a personal one.
 *
 * localSkills reads the start of each SKILL.md for the description. localSkillText reads one skill whole, found again
 * by its name, so a path never comes from the window, and gives its text without the front matter. When the skill has
 * more files, their folder is named with it, because the text points at them. A SKILL.md that is a link to a file of
 * another name is left out, so a cloned repository cannot show a private file under the name of a skill. Nothing is
 * written, and nothing goes to the network.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clipUnits } from '@shared/clip'
import type { LocalSkill, LocalSkillText } from '@shared/skill-colon-expand'
import { parseFrontMatter } from '../../shared/front-matter'

export const MAX_SKILL_TEXT = 256 * 1024
const HEAD = 4096
const FILE = 'SKILL.md'
const PROJECT = [
  '.claude/skills',
  '.agents/skills',
  '.codex/skills',
  '.cursor/skills',
  '.gemini/skills',
  '.opencode/skills',
  '.github/skills'
]

interface Found {
  name: string
  dir: string
  source: LocalSkill['source']
}

function roots(cwd: string): Array<{ dir: string; source: LocalSkill['source'] }> {
  const home = os.homedir()
  const user = [
    path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'skills'),
    path.join(home, '.agents', 'skills'),
    path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'skills'),
    path.join(home, '.cursor', 'skills'),
    path.join(home, '.gemini', 'skills'),
    path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'opencode', 'skills'),
    path.join(home, '.copilot', 'skills')
  ]
  return [
    ...(cwd ? PROJECT.map((dir) => ({ dir: path.join(cwd, dir), source: 'project' as const })) : []),
    ...user.map((dir) => ({ dir, source: 'user' as const }))
  ]
}

function namesIn(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith('.'))
      .map((e) => e.name)
  } catch {
    return []
  }
}

function isSkill(dir: string): boolean {
  try {
    const file = fs.realpathSync(path.join(dir, FILE))
    return path.basename(file) === FILE && fs.statSync(file).isFile()
  } catch {
    return false
  }
}

function found(cwd: string): Found[] {
  const seen = new Set<string>()
  const out: Found[] = []
  for (const root of roots(cwd))
    for (const name of namesIn(root.dir)) {
      const dir = path.join(root.dir, name)
      if (seen.has(name) || !/^[a-zA-Z0-9_-]+$/.test(name) || !isSkill(dir)) continue
      seen.add(name)
      out.push({ name, dir, source: root.source })
    }
  return out
}

function read(file: string, limit: number): string {
  const fd = fs.openSync(file, 'r')
  try {
    const buffer = Buffer.alloc(limit)
    return buffer.toString('utf8', 0, fs.readSync(fd, buffer, 0, limit, 0))
  } finally {
    fs.closeSync(fd)
  }
}

function descriptionOf(dir: string): string {
  try {
    const value = parseFrontMatter(read(path.join(dir, FILE), HEAD))?.fields.description ?? ''
    return clipUnits(value.replace(/\s+/g, ' ').trim(), 300)
  } catch {
    return ''
  }
}

export function localSkills(cwd: string): LocalSkill[] {
  return found(cwd).map((s) => ({ name: s.name, description: descriptionOf(s.dir), source: s.source }))
}

export function localSkillText(cwd: string, name: string): LocalSkillText {
  const skill = found(cwd).find((s) => s.name === name)
  if (!skill) throw new Error('Nie ma już takiego skilla na tym komputerze.')
  const file = path.join(skill.dir, FILE)
  if (fs.statSync(file).size > MAX_SKILL_TEXT) throw new Error('Skill jest za długi, żeby wstawić jego treść.')
  const raw = read(file, MAX_SKILL_TEXT)
  const text = (parseFrontMatter(raw)?.body ?? raw).trim()
  if (!text) throw new Error('Skill nie ma treści.')
  const more = fs.readdirSync(skill.dir).some((entry) => entry !== FILE && !entry.startsWith('.'))
  if (!more) return { text }
  const inside = skill.source === 'project' ? path.relative(cwd, skill.dir) : skill.dir
  return { text, folder: inside.replace(/\\/g, '/') }
}
