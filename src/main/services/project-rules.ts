/*
 * Merges the project's AGENTS.md into the TASK.md the app writes, for an agent that does not read AGENTS.md itself, so
 * every agent starts from the same project rules. Codex, Cursor, OpenCode, Amp, Droid and Kimi read AGENTS.md on their
 * own and get nothing extra; Claude Code reads it only when CLAUDE.md imports it with the line `@AGENTS.md`. The file
 * is read through the containment helper (a link, a path out of the project or a file that is not regular is skipped)
 * and cut to AGENTS_MD_MAX characters with a note, so a large file never fills the prompt.
 * Every agent also gets the project profile (`.skribly/project.json`, written by `agent-skills init`) and the workflow
 * file (`.skribly/workflow.md`, else `.tasks/workflow.md`) in TASK.md, read the same way and parsed as untrusted data
 * (@shared/project-profile). This replaces the old "adapt" step, which had an agent rewrite the installed skills: no
 * skill file and nothing under `.tasks/` is written here.
 */
import type { AgentId } from '@shared/types'
import {
  parseProjectProfile,
  PROFILE_PATH,
  profileMarkdown,
  WORKFLOW_MAX,
  WORKFLOW_PATHS,
  type ProjectProfileState,
  type ProjectWorkflow
} from '@shared/project-profile'
import { readInside } from './contained'

export const PROJECT_RULES_HEADING = '## Zasady projektu (AGENTS.md)'
export const AGENTS_MD_MAX = 12_000
const READ_LIMIT = 1_000_000
export const READS_AGENTS_MD: readonly AgentId[] = ['codex', 'cursor', 'opencode', 'amp', 'droid', 'kimi', 'grok']

const readText = (projectPath: string, ...parts: string[]): string | undefined => {
  try {
    return readInside(projectPath, parts, READ_LIMIT)?.toString('utf8')
  } catch {
    return undefined
  }
}

export function readsAgentsMd(agent: AgentId, projectPath: string): boolean {
  if (READS_AGENTS_MD.includes(agent)) return true
  if (agent !== 'claude') return false
  return /^@AGENTS\.md\s*$/m.test(readText(projectPath, 'CLAUDE.md') ?? '')
}

export function projectRulesMarkdown(projectPath: string, agent: AgentId): string {
  if (readsAgentsMd(agent, projectPath)) return ''
  const text = readText(projectPath, 'AGENTS.md')?.trim()
  if (!text) return ''
  const cut = text.length > AGENTS_MD_MAX
  return [
    PROJECT_RULES_HEADING,
    '',
    'Kopia AGENTS.md z katalogu projektu, bo ten agent nie czyta go sam. Obowiązuje tak jak plik.',
    '',
    cut ? text.slice(0, AGENTS_MD_MAX).trimEnd() : text,
    ...(cut ? ['', `_(przycięte do ${AGENTS_MD_MAX} znaków; całość w AGENTS.md)_`] : [])
  ].join('\n')
}

export function keptTail(old: string, headings: string[]): string {
  const lines = old.split('\n')
  const at = lines.findIndex((line) => headings.includes(line.trimEnd()))
  return at < 0 ? '' : lines.slice(at).join('\n').trimEnd()
}

const PROFILE_READ_LIMIT = 256 * 1024

export function readWorkflow(projectPath: string): ProjectWorkflow | undefined {
  for (const rel of WORKFLOW_PATHS) {
    const text = readText(projectPath, ...rel.split('/'))?.trim()
    if (!text) continue
    const cut = text.length > WORKFLOW_MAX
    return { rel, text: cut ? text.slice(0, WORKFLOW_MAX).trimEnd() : text, cut }
  }
  return undefined
}

export function readProjectProfile(projectPath: string): ProjectProfileState {
  const state: ProjectProfileState = { root: projectPath, workflow: readWorkflow(projectPath) }
  let body: string | undefined
  try {
    body = readInside(projectPath, PROFILE_PATH.split('/'), PROFILE_READ_LIMIT)?.toString('utf8')
  } catch {
    return { ...state, problem: 'unreadable' }
  }
  if (body === undefined) return state
  try {
    const profile = parseProjectProfile(JSON.parse(body))
    return profile ? { ...state, profile } : { ...state, problem: 'invalid' }
  } catch {
    return { ...state, problem: 'invalid' }
  }
}

export function projectProfileMarkdown(projectPath: string): string {
  const state = readProjectProfile(projectPath)
  return profileMarkdown(state.profile, state.workflow)
}
