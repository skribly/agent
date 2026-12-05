/*
 * Keeps the in-progress list short: archive a finished task, restore it, reset its state file or purge its folder.
 *
 * - Archive only marks the task in its meta.json and releases its worktree to the pool when that is clean; nothing is
 *   moved or deleted, so restore is a single flag.
 * - Reset writes a fresh STATE.md and removes SPEC.md and the drafts; the notes of the person, the fetched ticket, the
 *   attachments and the files the person added stay.
 * - Purge deletes the whole task folder inside the project's own `.skribly/tasks`, and only for an archived task, so a
 *   running task is never lost by one click. The branch and the worktree stay in git.
 */
import path from 'node:path'
import type { TaskLifecycleAction } from '@shared/types'
import { notesBody, writeNotes } from '@shared/task-notes'
import { getProject } from './projects'
import { removeInside } from './contained'
import { readTaskState, removeTaskPart, taskParts, writeTaskState } from './task-state-file'
import { STATE_TEMPLATE, readTaskMeta, taskDir, writeTaskMeta } from './tasks'

export async function taskLifecycle(opts: {
  projectId: string
  key: string
  action: TaskLifecycleAction
}): Promise<void> {
  const project = getProject(opts.projectId)
  const dir = taskDir(project.path, opts.key)
  const meta = readTaskMeta(dir)
  if (!meta) throw new Error('Nie ma takiego zadania w tym projekcie.')
  if (opts.action === 'archive') {
    writeTaskMeta(dir, { archived: new Date().toISOString() })
    const pool = await import('./worktree-pool')
    await pool.releaseTaskWorktree(project.id, opts.key).catch(() => undefined)
    return
  }
  if (opts.action === 'restore') {
    writeTaskMeta(dir, { archived: undefined })
    return
  }
  if (opts.action === 'reset') {
    const notes = notesBody(readTaskState(project.path, dir))
    writeTaskState(project.path, dir, writeNotes(STATE_TEMPLATE({ key: meta.key, title: meta.title }), notes))
    removeTaskPart(project.path, dir, 'SPEC.md')
    removeTaskPart(project.path, dir, 'drafts')
    return
  }
  if (!meta.archived) throw new Error('Do usunięcia na stałe najpierw zarchiwizuj zadanie.')
  if (path.basename(path.dirname(dir)) !== 'tasks') throw new Error('Folder zadania leży poza projektem.')
  removeInside(project.path, taskParts(project.path, dir, ''))
}
