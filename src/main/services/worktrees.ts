/*
 * This service creates, lists, and removes Git worktrees for project agents.
 * It keeps parallel agent work isolated while preserving the repository history.
 * A worktree is a separate folder with the same git history, so several agents work in parallel without touching each
 * other's files. Worktrees made before the rename stay in ~/.skryba/worktrees (git remembers their paths) and new ones
 * are made here. The folder is named after the first words of the branch, so two long branches can ask for one folder:
 * the second gets a number. Removing deletes the folder and keeps the branch; git refuses with unsaved changes unless
 * forced.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Worktree } from '@shared/types'
import { PROJECT_DIR } from '../legacy'
import { excludeLocally, git } from './git'
import { getProject } from './projects'
import { getSettings } from './settings'
import { slug } from './tasks'

export const worktreesRoot = (): string =>
  getSettings().worktreesDir || path.join(os.homedir(), PROJECT_DIR, 'worktrees')

export function parseWorktrees(text: string): Worktree[] {
  return text
    .split(/\n\n+/)
    .map((block) => {
      const get = (key: string) =>
        block
          .split('\n')
          .find((l) => l.startsWith(key + ' '))
          ?.slice(key.length + 1)
      const lines = block.split('\n')
      return {
        path: get('worktree') || '',
        head: get('HEAD') || '',
        branch: (get('branch') || (lines.includes('detached') ? '(odłączony HEAD)' : '')).replace(/^refs\/heads\//, ''),
        main: false,
        locked: lines.some((l) => l.startsWith('locked'))
      }
    })
    .filter((w) => w.path)
    .map((w, i) => Object.assign({}, w, { main: i === 0 }))
}

export async function worktreeList(projectId: string): Promise<Worktree[]> {
  const out = await git(getProject(projectId).path, ['worktree', 'list', '--porcelain']).catch(() => '')
  return parseWorktrees(out.trim())
}

function freeFolder(folder: string): string {
  let next = folder
  for (let n = 2; fs.existsSync(next); n++) next = `${folder}-${n}`
  return next
}

export async function worktreeCreate(opts: { projectId: string; branch: string; base?: string }): Promise<Worktree> {
  const project = getProject(opts.projectId)
  const branch = opts.branch.trim()
  if (!branch || /\s|\.\.|^-/.test(branch)) throw new Error('Nieprawidłowa nazwa gałęzi.')
  const existing = (await worktreeList(project.id)).find((w) => w.branch === branch)
  if (existing) return existing
  const dir = freeFolder(
    path.join(worktreesRoot(), slug(path.basename(project.path)) || 'repo', slug(branch) || 'galaz')
  )
  fs.mkdirSync(path.dirname(dir), { recursive: true })
  const local = (await git(project.path, ['branch', '--list', branch])).trim()
  await git(
    project.path,
    local ? ['worktree', 'add', dir, branch] : ['worktree', 'add', '-b', branch, dir, opts.base || 'HEAD']
  )
  await excludeLocally(dir, `${PROJECT_DIR}/`).catch(() => undefined)
  return (
    (await worktreeList(project.id)).find((w) => path.resolve(w.path) === path.resolve(dir)) || {
      path: dir,
      branch,
      head: '',
      main: false
    }
  )
}

export async function worktreeRemove(opts: { projectId: string; path: string; force?: boolean }): Promise<void> {
  const project = getProject(opts.projectId)
  await git(project.path, ['worktree', 'remove', ...(opts.force ? ['--force'] : []), opts.path])
  await git(project.path, ['worktree', 'prune']).catch(() => undefined)
}
