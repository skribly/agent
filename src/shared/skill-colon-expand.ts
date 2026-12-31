/*
 * Detects colon skill triggers (`:skill-name`) at the composer cursor, filters
 * matching local skills, and expands the chosen skill body into the prompt.
 */

export interface ExpandableSkill {
  id: string
  slug: string
  title: string
  body: string
}

export interface ColonTriggerMatch {
  start: number
  end: number
  query: string
}

export function detectColonSkillTrigger(text: string, cursor: number): ColonTriggerMatch | undefined {
  const safeCursor = Math.max(0, Math.min(cursor, text.length))
  const before = text.slice(0, safeCursor)
  const match = /(?:^|[\s(]):([a-zA-Z0-9_-]*)$/.exec(before)
  if (!match) return undefined
  const query = match[1] ?? ''
  const start = safeCursor - query.length - 1
  return { start, end: safeCursor, query }
}

export function filterSkillsForColon(skills: readonly ExpandableSkill[], query: string, limit = 8): ExpandableSkill[] {
  const needle = query.trim().toLowerCase()
  const ranked: { skill: ExpandableSkill; rank: number }[] = []

  for (const skill of skills) {
    const slug = skill.slug.toLowerCase()
    const title = skill.title.toLowerCase()
    if (!needle) {
      ranked.push({ skill, rank: 1 })
      continue
    }
    if (slug === needle) ranked.push({ skill, rank: 4 })
    else if (slug.startsWith(needle)) ranked.push({ skill, rank: 3 })
    else if (slug.includes(needle) || title.includes(needle)) ranked.push({ skill, rank: 2 })
  }

  return ranked
    .toSorted((a, b) => {
      if (b.rank !== a.rank) return b.rank - a.rank
      return a.skill.slug.localeCompare(b.skill.slug)
    })
    .slice(0, Math.max(1, limit))
    .map((item) => item.skill)
}

export function expandSkillIntoPrompt(
  text: string,
  trigger: ColonTriggerMatch,
  skill: ExpandableSkill
): { text: string; cursor: number } {
  const body = skill.body.trim()
  const prefix = text.slice(0, trigger.start)
  const suffix = text.slice(trigger.end)
  const sep = suffix.length > 0 && !/^\s/.test(suffix) ? ' ' : ''
  const nextText = `${prefix}${body}${sep}${suffix}`
  return {
    text: nextText,
    cursor: prefix.length + body.length
  }
}
