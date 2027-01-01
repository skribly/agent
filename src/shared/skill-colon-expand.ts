/*
 * The colon list of the chat composer: `:` and a part of a name lists the skills on this computer, and a pick puts the
 * text of the skill into the message, where the person can cut and change it before sending. A slash only names a skill
 * for the agent to load; the colon brings its words, so it works with an agent that knows no skills.
 *
 * - colonTrigger finds the `:word` at the caret. It has to start the text or follow a space, a line break or an open
 *   bracket, so a time, an address or `a:b` opens nothing.
 * - colonItems ranks the skills: the name first, then the words of the description.
 * - colonMarked says whether the first row is marked, so that Enter takes it. A bare colon and one letter mark nothing:
 *   `:D` and Enter has to send the message.
 * - insertSkill replaces the `:word` with the text. A text of several lines stands on its own lines, because its first
 *   heading or list would break in the middle of a sentence.
 */
import type { Suggestion } from './prompt-suggest'

export interface LocalSkill {
  name: string
  description: string
  source: 'project' | 'user'
}

export interface LocalSkillText {
  text: string
  folder?: string
}

export interface ColonTrigger {
  start: number
  end: number
  query: string
}

export const COLON_LIMIT = 60
const WORD = /[a-zA-Z0-9_-]/

export function colonTrigger(text: string, caret: number): ColonTrigger | undefined {
  if (caret < 1 || caret > text.length) return undefined
  let start = caret
  while (start > 0 && WORD.test(text[start - 1])) start -= 1
  if (text[start - 1] !== ':') return undefined
  start -= 1
  if (start > 0 && !/[\s([{]/.test(text[start - 1])) return undefined
  let end = caret
  while (end < text.length && WORD.test(text[end])) end += 1
  return { start, end, query: text.slice(start + 1, caret) }
}

function tier(skill: LocalSkill, q: string): number {
  if (!q) return 0
  const name = skill.name.toLowerCase()
  if (name === q) return 0
  if (name.startsWith(q)) return 1
  if (name.includes(q)) return 2
  if (q.length > 2 && skill.description.toLowerCase().includes(q)) return 3
  return 9
}

export function colonItems(skills: readonly LocalSkill[], query: string, limit = COLON_LIMIT): Suggestion[] {
  const q = query.toLowerCase()
  return skills
    .map((skill) => ({ skill, tier: tier(skill, q) }))
    .filter((r) => r.tier < 9)
    .toSorted((a, b) => a.tier - b.tier || a.skill.name.localeCompare(b.skill.name))
    .slice(0, limit)
    .map(({ skill }) => ({
      id: `colon:${skill.name}`,
      kind: 'skill' as const,
      label: `:${skill.name}`,
      detail: skill.description || undefined,
      insert: skill.name,
      scope: skill.source === 'project' ? ('project' as const) : ('global' as const)
    }))
}

export const colonMarked = (query: string): boolean => query.length > 1

export function insertSkill(text: string, at: ColonTrigger, body: string): { text: string; caret: number } {
  const words = body.trim()
  const before = text.slice(0, at.start)
  const after = text.slice(at.end)
  if (!words.includes('\n')) {
    const gap = after && !/^\s/.test(after) ? ' ' : ''
    return { text: `${before}${words}${gap}${after}`, caret: before.length + words.length }
  }
  const head = before.trim() ? `${before.trimEnd()}\n\n` : ''
  const tail = after.trim() ? `\n\n${after.trimStart()}` : ''
  return { text: `${head}${words}${tail}`, caret: head.length + words.length }
}
