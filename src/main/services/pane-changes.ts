/*
 * Reads the change preview of one terminal pane: git status and `git diff --numstat HEAD` of the pane's own working
 * folder (its worktree when it has one), so the list is the pane's work and not the project's. Read-only and run only when
 * the renderer asks, which is when the preview is opened or the pane's agent changes state.
 */
import { paneChanges, type PaneChanges } from '@shared/pane-changes'
import { run } from '../env'
import { status } from './git'
import { getTerminal } from './pty'

export async function terminalChanges(id: string): Promise<PaneChanges> {
  const t = getTerminal(id)
  if (!t) throw new Error('Terminal został zamknięty.')
  const st = await status(t.cwd)
  if (!st.isRepo) return { branch: '', files: [], more: 0 }
  const numstat = await run('git', ['diff', '--numstat', 'HEAD'], { cwd: t.cwd, timeout: 20_000 })
  return paneChanges(st.branch, st.files, numstat.code === 0 ? numstat.stdout : '')
}
