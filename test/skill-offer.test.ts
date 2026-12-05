/*
 * Tests of the skills offer (src/shared/skill-offer.ts): a skill that is on for the project and known to the skills
 * repository is offered to an agent that does not have it in its own folder yet, a skill that is off, unknown or
 * already installed for that agent is not, and an agent agent-skills does not install for gets nothing.
 */
import { describe, expect, it } from 'vitest'
import { missingSkills } from '../src/shared/skill-offer'
import type { ProjectSkill, SkillInfo } from '../src/shared/types'

const projectSkill = (name: string, on: boolean): ProjectSkill => ({
  name,
  title: name,
  summary: '',
  stacks: [],
  fits: on,
  installed: on,
  state: on ? 'enabled' : 'disabled',
  on
})

const repoSkill = (name: string, installed: SkillInfo['installed']): SkillInfo => ({
  name,
  title: name,
  description: '',
  category: 'workflow',
  targets: ['claude', 'codex'],
  tags: [],
  path: `skills/${name}`,
  installed
})

const project = [projectSkill('review', true), projectSkill('commit', true), projectSkill('seo-audit', false)]
const repo = [
  repoSkill('review', { claude: true, codex: false }),
  repoSkill('commit', { claude: true, codex: true }),
  repoSkill('seo-audit', {})
]

describe('missingSkills', () => {
  it('offers the skills that are on but not installed for this agent', () => {
    expect(missingSkills(project, repo, 'codex')).toEqual(['review'])
    expect(missingSkills(project, repo, 'cursor')).toEqual(['commit', 'review'])
    expect(missingSkills(project, repo, 'claude')).toEqual([])
  })

  it('skips unknown skills and agents without a skills folder', () => {
    expect(missingSkills([...project, projectSkill('local-only', true)], repo, 'codex')).toEqual(['review'])
    expect(missingSkills(project, repo, 'aider')).toEqual([])
    expect(missingSkills(project, repo, undefined)).toEqual([])
  })
})
