/*
 * From a grouped production error, rank a suspected commit range in the current project and start an agent or a
 * draft pull request that describes the cause and a proposed fix. The draft is always created with `--draft` and
 * never from main or develop; nothing is merged.
 */
import type { AgentId, GitCommit, TerminalInfo } from '@shared/types'
import {
  draftPrBody,
  draftPrTitle,
  fingerprintOf,
  parseProductionError,
  suggestCommitRange,
  type CommitRange
} from '@shared/production-error'
import { git, log } from './git'
import { ghPrCreateDraft } from './github'
import { getProject } from './projects'
import { createTerminal } from './pty'

const filesOf = async (cwd: string, hash: string): Promise<string[]> =>
  (await git(cwd, ['diff-tree', '--no-commit-id', '--name-only', '-r', hash]).catch(() => ''))
    .split('\n')
    .filter(Boolean)

export async function productionErrorRange(projectId: string, input: unknown): Promise<CommitRange> {
  const error = parseProductionError(input)
  if (!error) throw new Error('Niepoprawny raport błędu produkcyjnego.')
  const cwd = getProject(projectId).path
  const commits = (await log(cwd, 80, true)).slice(0, 80)
  const withFiles = await Promise.all(
    commits.map(async (commit: GitCommit) => ({
      hash: commit.hash,
      subject: commit.subject,
      date: commit.date,
      author: commit.author,
      files: await filesOf(cwd, commit.hash)
    }))
  )
  return suggestCommitRange(withFiles, error)
}

export async function productionErrorStart(
  projectId: string,
  input: unknown,
  agent: AgentId
): Promise<{ terminal: TerminalInfo; range: CommitRange; fingerprint: string }> {
  const error = parseProductionError(input)
  if (!error) throw new Error('Niepoprawny raport błędu produkcyjnego.')
  const range = await productionErrorRange(projectId, error)
  const project = getProject(projectId)
  const body = draftPrBody(error, range)
  const prompt = [
    'Zbadaj ten błąd produkcyjny i zaproponuj poprawkę na osobnej gałęzi.',
    'Nie merguj i nie wypychaj do main ani develop. Szkic pull requesta można otworzyć tylko na prośbę osoby i tylko jako draft.',
    body
  ].join('\n\n')
  const terminal = await createTerminal({
    kind: agent,
    cwd: project.path,
    projectId: project.id,
    title: `Błąd produkcyjny: ${error.title}`.slice(0, 80),
    prompt
  })
  return { terminal, range, fingerprint: fingerprintOf(error) }
}

export async function productionErrorDraft(
  projectId: string,
  input: unknown
): Promise<{ url: string; branch: string }> {
  const error = parseProductionError(input)
  if (!error) throw new Error('Niepoprawny raport błędu produkcyjnego.')
  const range = await productionErrorRange(projectId, error)
  return ghPrCreateDraft(projectId, { title: draftPrTitle(error), body: draftPrBody(error, range) })
}
