/*
 * The drafts of a task: estimate, comment, merge request and end-to-end test report text that a stage wrote into the
 * task folder (`drafts/`). The person can read, edit, copy and remove them. Only the four fixed file names of shared/task-stages.ts are ever
 * touched, so no path comes from the renderer. Nothing here sends anything anywhere: posting a comment goes through
 * the existing `taskComment`, after the person confirms.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { TaskDraft } from '@shared/types'
import { DRAFT_FILES, type DraftKind } from '@shared/task-stages'
import { getProject } from './projects'
import { taskDir } from './tasks'

const KINDS = Object.keys(DRAFT_FILES) as DraftKind[]
const MAX_DRAFT = 200_000

const fileOf = (projectId: string, key: string, kind: DraftKind): string => {
  if (!KINDS.includes(kind)) throw new Error('Nieznany rodzaj szkicu.')
  return path.join(taskDir(getProject(projectId).path, key), DRAFT_FILES[kind])
}

export function taskDrafts(key: string, projectId: string): TaskDraft[] {
  const out: TaskDraft[] = []
  for (const kind of KINDS) {
    const file = fileOf(projectId, key, kind)
    try {
      const stat = fs.statSync(file)
      if (stat.isFile()) out.push({ kind, text: fs.readFileSync(file, 'utf8'), updated: stat.mtime.toISOString() })
    } catch {}
  }
  return out
}

export function saveTaskDraft(opts: { projectId: string; key: string; kind: DraftKind; text: string }): TaskDraft[] {
  const file = fileOf(opts.projectId, opts.key, opts.kind)
  if (typeof opts.text !== 'string' || opts.text.length > MAX_DRAFT) throw new Error('Szkic jest za długi.')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, opts.text)
  return taskDrafts(opts.key, opts.projectId)
}

export function removeTaskDraft(opts: { projectId: string; key: string; kind: DraftKind }): TaskDraft[] {
  fs.rmSync(fileOf(opts.projectId, opts.key, opts.kind), { force: true })
  return taskDrafts(opts.key, opts.projectId)
}
