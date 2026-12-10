/*
 * Merges the project's AGENTS.md into the TASK.md the app writes, for an agent that does not read AGENTS.md itself, so
 * every agent starts from the same project rules. Codex, Cursor, OpenCode, Amp, Droid and Kimi read AGENTS.md on their
 * own and get nothing extra; Claude Code reads it only when CLAUDE.md imports it with the line `@AGENTS.md`. The file
 * is read through the containment helper (a link, a path out of the project or a file that is not regular is skipped)
 * and cut to AGENTS_MD_MAX characters with a note, so a large file never fills the prompt.
 */
import type { AgentId } from '@shared/types'
import { readInside } from './contained'

export const PROJECT_RULES_HEADING = '## Zasady projektu (AGENTS.md)'
export const AGENTS_MD_MAX = 12_000
const READ_LIMIT = 1_000_000
export const READS_AGENTS_MD: readonly AgentId[] = ['codex', 'cursor', 'opencode', 'amp', 'droid', 'kimi']

const readText = (projectPath: string, name: string): string | undefined => {
  try {
    return readInside(projectPath, [name], READ_LIMIT)?.toString('utf8')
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
  const at = headings.map((h) => old.indexOf(h)).filter((i) => i >= 0)
  return at.length ? old.slice(Math.min(...at)).trimEnd() : ''
}
