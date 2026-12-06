/*
 * The drafts of a task: estimate, comment, merge request and end-to-end test report text that a stage wrote into the
 * task folder (`drafts/`). The person can read, edit, copy and remove them. Only the four fixed file names of shared/task-stages.ts are ever
 * touched, so no path comes from the renderer. Nothing here sends anything anywhere: posting a comment goes through
 * the existing `taskComment`, after the person confirms. The task folder may come from a cloned repository, so every
 * read, write and removal goes through contained.ts and refuses a symbolic link on the way instead of following it.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { TaskDraft } from '@shared/types'
import { DRAFT_FILES, type DraftKind } from '@shared/task-stages'
import { inside, readNoFollow, replaceFile } from './contained'
import { getProject } from './projects'
import { taskDir } from './tasks'

const KINDS = Object.keys(DRAFT_FILES) as DraftKind[]
const MAX_DRAFT = 200_000

const fileOf = (projectId: string, key: string, kind: DraftKind): { root: string; parts: string[] } => {
  if (!KINDS.includes(kind)) throw new Error('Nieznany rodzaj szkicu.')
  const root = getProject(projectId).path
  const file = path.join(taskDir(root, key), DRAFT_FILES[kind])
  return { root, parts: path.relative(root, file).split(path.sep) }
}

export function taskDrafts(key: string, projectId: string): TaskDraft[] {
  const out: TaskDraft[] = []
  for (const kind of KINDS) {
    const { root, parts } = fileOf(projectId, key, kind)
    try {
      const file = inside(root, parts, 'file')
      if (!file) continue
      const text = readNoFollow(file, MAX_DRAFT * 4).toString('utf8')
      out.push({ kind, text, updated: fs.statSync(file).mtime.toISOString() })
    } catch {}
  }
  return out
}

export function saveTaskDraft(opts: { projectId: string; key: string; kind: DraftKind; text: string }): TaskDraft[] {
  const { root, parts } = fileOf(opts.projectId, opts.key, opts.kind)
  if (typeof opts.text !== 'string' || opts.text.length > MAX_DRAFT) throw new Error('Szkic jest za długi.')
  replaceFile(root, parts, opts.text)
  return taskDrafts(opts.key, opts.projectId)
}

export function removeTaskDraft(opts: { projectId: string; key: string; kind: DraftKind }): TaskDraft[] {
  const { root, parts } = fileOf(opts.projectId, opts.key, opts.kind)
  const file = inside(root, parts, 'file')
  if (file) fs.rmSync(file, { force: true })
  return taskDrafts(opts.key, opts.projectId)
}
