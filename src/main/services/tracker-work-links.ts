/*
 * Links the work of a task to its issue in the work graph of Skribly Tracker, for a project whose session reporting is
 * on: the branch of the task, its commits and its pull request (or merge request).
 *
 * - The branch is the one the task recorded in its meta.json at the start. It is linked once it is on origin, read from
 *   the local copy of origin (no fetch), and so are its commits: those the base branch does not have, the newest 20 at a
 *   time. Work that was never pushed is not named anywhere.
 * - A pull request is linked when the app itself created it or read it as the open one of the current branch, and a task
 *   recorded that branch.
 * - Each link is written once: what the Tracker took, or refused for good, is remembered in `tracker-work-links.json`. A
 *   call that failed for now ends the pass, and the next finished turn tries again.
 * - The repository address goes without a login, a password or the `.git` ending.
 */
import { repositoryUrl } from '@shared/merge-request'
import type { PrResult } from '@shared/types'
import { run } from '../env'
import { eachSequential } from '../sequential'
import { readJson, writeJson } from '../store'
import { reviewBase } from './git'
import { getProject } from './projects'
import { localTasks, readTaskMeta, taskDir } from './tasks'
import { linkTrackerWork, TrackerRefusal, type TrackerWorkLink } from './tracker-sessions'
import { trackerTarget } from './tracker-target'

const FILE = 'tracker-work-links'
const MAX_COMMITS = 20
const KEEP_TASKS = 300
const KEEP_LINKS = 500
const REFUSED_FOR_GOOD: ReadonlySet<number> = new Set([400, 422])

const idOf = (link: TrackerWorkLink): string => {
  if (link.kind === 'pull_request') return `pull_request ${link.pull_request_url}`
  return `${link.kind} ${link.repository_url} ${link.kind === 'branch' ? link.branch_name : link.commit_sha}`
}

const written = (): Record<string, string[]> => readJson<Record<string, string[]>>(FILE, {})

function remember(task: string, id: string): void {
  const { [task]: known = [], ...others } = written()
  const tasks = [...Object.entries(others), [task, [...known, id].slice(-KEEP_LINKS)] as const]
  writeJson(FILE, Object.fromEntries(tasks.slice(-KEEP_TASKS)))
}

async function write(projectId: string, key: string, links: TrackerWorkLink[]): Promise<void> {
  const task = `${projectId}:${key}`
  const known = new Set(written()[task])
  const fresh = links.filter((link) => !known.has(idOf(link)))
  const target = fresh.length ? await trackerTarget(projectId) : undefined
  if (!target) return
  await eachSequential(fresh, async (link) => {
    try {
      await linkTrackerWork(target, key, link)
    } catch (error) {
      if (!(error instanceof TrackerRefusal) || !REFUSED_FOR_GOOD.has(error.status)) throw error
    }
    remember(task, idOf(link))
  })
}

const lines = async (cwd: string, args: string[]): Promise<string[]> => {
  const result = await run('git', args, { cwd })
  return result.code === 0 ? result.stdout.split('\n').filter(Boolean) : []
}

const fromThisTracker = (projectId: string, trackerId: string | undefined): boolean =>
  trackerId === undefined || trackerId === getProject(projectId).config.trackerId

async function pushedWork(projectId: string, branch: string): Promise<TrackerWorkLink[]> {
  const { path: cwd, config } = getProject(projectId)
  const [remote = ''] = await lines(cwd, ['remote', 'get-url', 'origin'])
  const repository_url = repositoryUrl(remote)
  const pushed = `refs/remotes/origin/${branch}`
  const [tip] = await lines(cwd, ['rev-parse', '--verify', '--quiet', `${pushed}^{commit}`])
  if (!repository_url || !tip) return []
  const base = await reviewBase(cwd, config.baseBranch)
  if (!base || base === branch || base === `origin/${branch}`) return []
  const commits = await lines(cwd, ['log', '--format=%H', '-n', String(MAX_COMMITS), pushed, `^${base}`, '--'])
  return [
    { kind: 'branch', repository_url, branch_name: branch },
    ...commits.toReversed().map((commit_sha) => ({ kind: 'commit' as const, repository_url, commit_sha }))
  ]
}

export async function linkTaskWork(projectId: string, key: string): Promise<void> {
  if (!(await trackerTarget(projectId))) return
  const meta = readTaskMeta(taskDir(getProject(projectId).path, key))
  if (!meta?.branch || !fromThisTracker(projectId, meta.trackerId)) return
  await write(projectId, key, await pushedWork(projectId, meta.branch))
}

async function linkPullRequest(projectId: string, url: string): Promise<void> {
  if (!/^https?:\/\//u.test(url) || !(await trackerTarget(projectId))) return
  const { path: cwd } = getProject(projectId)
  const [branch] = await lines(cwd, ['branch', '--show-current'])
  const task = branch ? localTasks(projectId).find((one) => one.branch === branch) : undefined
  if (!task || !fromThisTracker(projectId, readTaskMeta(task.dir)?.trackerId)) return
  await write(projectId, task.key, [{ kind: 'pull_request', pull_request_url: url }])
}

export function notePullRequest<T extends Pick<PrResult, 'url'> | null>(projectId: string, found: T): T {
  if (found) void linkPullRequest(projectId, found.url).catch(() => undefined)
  return found
}
