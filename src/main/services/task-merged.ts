/*
 * Sets a task's stage by itself when its branch has been merged into the project's base branch, so nobody has to click
 * it by hand. It reads git only (no network, no polling): the renderer asks when the task list opens.
 *
 * A task counts as merged when its local branch exists, is not the base branch itself and its tip is the second parent of
 * a merge commit among the last 500 merges of the base branch (origin's copy when there is one, so a merge done on the
 * forge counts after a fetch). A branch that was only created, a fast-forward and a squash merge leave no such commit and
 * stay manual. Only STATE.md of the task changes: `Etap: gotowe`, written through the containment helper so a link planted in the repository is never followed.
 */
import type { Project } from '@shared/types'
import { markMerged } from '@shared/task-merged'
import { run } from '../env'
import { eachSequential } from '../sequential'
import { reviewBase } from './git'
import { listProjects } from './projects'
import { localTasks } from './tasks'
import { readTaskState, writeTaskState } from './task-state-file'

const tip = async (cwd: string, ref: string): Promise<string | undefined> => {
  const r = await run('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd })
  return r.code === 0 ? r.stdout.trim() : undefined
}

const mergeParents = async (cwd: string, base: string): Promise<Set<string>> => {
  const r = await run('git', ['log', '--merges', '-n', '500', '--format=%P', base], { cwd })
  const tips = new Set<string>()
  if (r.code === 0)
    for (const line of r.stdout.split('\n')) for (const p of line.trim().split(' ').slice(1)) tips.add(p)
  return tips
}

async function syncProject(project: Project, changed: string[]): Promise<void> {
  const tasks = localTasks(project.id).filter((t) => t.branch && t.stage !== 'gotowe')
  if (!tasks.length) return
  const base = await reviewBase(project.path, project.config.baseBranch).catch(() => undefined)
  if (!base) return
  const baseTip = await tip(project.path, base)
  const mergedTips = await mergeParents(project.path, base)
  await eachSequential(tasks, async (task) => {
    const branch = task.branch as string
    if (branch === base || base === `origin/${branch}`) return
    const branchTip = await tip(project.path, branch)
    if (!branchTip || branchTip === baseTip || !mergedTips.has(branchTip)) return
    try {
      writeTaskState(project.path, task.dir, markMerged(readTaskState(project.path, task.dir)))
      changed.push(task.key)
    } catch {}
  })
}

export async function syncMergedTasks(projectId?: string): Promise<string[]> {
  const changed: string[] = []
  await eachSequential(
    listProjects().filter((p) => !projectId || p.id === projectId),
    (project) => syncProject(project, changed)
  )
  return changed
}
