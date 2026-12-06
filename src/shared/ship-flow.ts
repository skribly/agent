/*
 * Plans the one-button finish of a session: commit what changed, push the branch and open a pull or merge request.
 * It is used by the session composer to show what will run, and what stops it, before the person confirms.
 *
 * Nothing here runs git; it only reads a git status and the forge login state, so the same rules can be tested.
 */
import type { GitStatus } from './types'

export type ShipStep = 'commit' | 'push' | 'pr'

export interface ShipInput {
  status: GitStatus
  base?: string
  forge?: { remote?: boolean; authenticated?: boolean }
}

export const PROTECTED = ['main', 'master', 'develop']

export function onBaseBranch(branch: string, base?: string): boolean {
  return base ? branch === base : PROTECTED.includes(branch)
}

export function shipSteps({ status }: ShipInput): ShipStep[] {
  const steps: ShipStep[] = []
  if (status.files.length) steps.push('commit')
  if (status.files.length || status.ahead > 0 || !status.upstream) steps.push('push')
  steps.push('pr')
  return steps
}

export function shipBlockers({ status, base, forge }: ShipInput): string[] {
  if (!status.isRepo) return ['Ten folder nie jest repozytorium git.']
  const out: string[] = []
  if (!status.branch) out.push('Brak bieżącej gałęzi (odłączony HEAD).')
  else if (onBaseBranch(status.branch, base)) out.push('Jesteś na gałęzi bazowej — przełącz się na gałąź tematyczną.')
  if (status.files.some((f) => f.kind === 'conflict')) out.push('Najpierw rozwiąż konflikty.')
  if (status.behind > 0) out.push('Gałąź jest za zdalną — najpierw pobierz zmiany.')
  if (!status.files.length && status.ahead === 0 && status.upstream)
    out.push('Nie ma nic do zapisania ani wypchnięcia.')
  if (forge?.remote === false) out.push('Repozytorium nie ma origin na GitHubie ani GitLabie.')
  else if (forge && !forge.authenticated) out.push('Zaloguj się do gh albo glab w panelu zmian.')
  return out
}
