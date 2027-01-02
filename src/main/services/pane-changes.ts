/*
 * Reads the change preview of one terminal pane: git status and `git diff --numstat HEAD` of the pane's own working
 * folder (its worktree when it has one), so the list is the pane's work and not the project's. Read-only and run only when
 * the renderer asks, which is when the preview is opened or the pane's agent changes state. terminalDiff reads one of
 * those files, as it is in HEAD and in the folder; a path that is not in the list of changes is refused. A chat has no
 * terminal, so folderChanges reads the folder it works in.
 */
import { paneChanges, type PaneChanges, type PaneDiff } from '@shared/pane-changes'
import { run } from '../env'
import { diff, status } from './git'
import { getTerminal } from './pty'

export async function folderChanges(cwd: string): Promise<PaneChanges> {
  const st = await status(cwd)
  if (!st.isRepo) return { branch: '', files: [], more: 0 }
  const numstat = await run('git', ['diff', '--numstat', 'HEAD'], { cwd, timeout: 20_000 })
  return paneChanges(st.branch, st.files, numstat.code === 0 ? numstat.stdout : '')
}

export async function terminalChanges(id: string): Promise<PaneChanges> {
  const t = getTerminal(id)
  if (!t) throw new Error('Terminal został zamknięty.')
  return folderChanges(t.cwd)
}

export async function terminalDiff(id: string, file: string): Promise<PaneDiff> {
  const t = getTerminal(id)
  if (!t) throw new Error('Terminal został zamknięty.')
  const st = await status(t.cwd)
  if (!st.files.some((f) => f.path === file)) throw new Error('Tego pliku nie ma już wśród zmian.')
  const top = await run('git', ['rev-parse', '--show-toplevel'], { cwd: t.cwd })
  const root = top.stdout.trim() || t.cwd
  const [head, folder] = await Promise.all([diff(root, file, true), diff(root, file, false)])
  return {
    original: head.original,
    modified: folder.modified,
    language: folder.language,
    ...(head.binary || folder.binary ? { binary: true } : {})
  }
}
