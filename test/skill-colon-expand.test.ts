/*
 * Verifies colon skill trigger detection, skill ranking, and prompt body
 * expansion with updated cursor placement.
 */

import { describe, expect, it } from 'vitest'
import {
  detectColonSkillTrigger,
  expandSkillIntoPrompt,
  filterSkillsForColon,
  type ExpandableSkill
} from '../src/shared/skill-colon-expand'

const skills: ExpandableSkill[] = [
  { id: '1', slug: 'review-pr', title: 'Review pull request', body: 'Check diff, tests, and security.' },
  { id: '2', slug: 'review', title: 'Quick review', body: 'Review changed files.' },
  { id: '3', slug: 'deploy-check', title: 'Deploy checklist', body: 'Verify migrations and env.' }
]

describe('skill-colon-expand', () => {
  it('detects colon triggers at word boundaries and ignores mid-word colons', () => {
    expect(detectColonSkillTrigger('Please :rev', 11)).toEqual({ start: 7, end: 11, query: 'rev' })
    expect(detectColonSkillTrigger('http://localhost:3000', 21)).toBeUndefined()
  })

  it('ranks exact and prefix slug matches first and expands into prompt', () => {
    const matches = filterSkillsForColon(skills, 'review')
    expect(matches.map((s) => s.slug)).toEqual(['review', 'review-pr'])

    const trigger = detectColonSkillTrigger('Run :review now', 11)
    if (!trigger) throw new Error('expected colon trigger')
    const expanded = expandSkillIntoPrompt('Run :review now', trigger, matches[0])
    expect(expanded.text).toBe('Run Review changed files. now')
    expect(expanded.cursor).toBe(25)
  })
})
