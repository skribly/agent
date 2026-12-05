/*
 * Which skills to offer to an agent session: the skills that are on for its project (enabled by hand or fitting the
 * stack and installed, as the agent-skills CLI reports them) but not yet in the place where this agent reads skills.
 * Only the agents agent-skills installs for have a target; for any other agent there is nothing to offer. Pure and
 * shared, so the agent session bar and the tests use the same rule.
 */
import type { AgentId, ProjectSkill, SkillInfo, SkillTarget } from './types'

export const SKILL_TARGET_OF: Partial<Record<AgentId, SkillTarget>> = {
  claude: 'claude',
  codex: 'codex',
  cursor: 'cursor',
  gemini: 'gemini',
  opencode: 'opencode',
  copilot: 'copilot'
}

export function missingSkills(project: ProjectSkill[], repo: SkillInfo[], agent: AgentId | undefined): string[] {
  const target = agent ? SKILL_TARGET_OF[agent] : undefined
  if (!target) return []
  const known = new Map(repo.map((skill) => [skill.name, skill]))
  return project
    .filter((skill) => skill.on && known.has(skill.name))
    .filter((skill) => known.get(skill.name)?.installed[target] !== true)
    .map((skill) => skill.name)
    .toSorted()
}
