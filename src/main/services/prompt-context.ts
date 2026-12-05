/*
 * Feeds the prompt suggestions of the agent composer: the skills of a project and the context of the folder an agent
 * works in.
 *
 * Skills come from the agent-skills CLI of the synced skills repository, run in a worker thread of the app like the
 * install of skills.ts (`list --json` for the one-line descriptions, `project list --project <dir> --json` for what is
 * installed and not switched off, both at once), with argument arrays and a timeout. Without the CLI, or when it
 * fails, the skill folders installed in the project are read instead. The answer is kept for two minutes per project,
 * so typing a slash again starts no new worker, and is forgotten when skills are installed, synced or switched. The
 * renderer asks each time the person starts a slash command.
 *
 * The context is local: the task of the folder (a pane of that task in the same folder, the worktree written in the
 * task's meta.json, or the task's branch checked out there), the number of changed files from git status, and a
 * failing check (a shell pane in the same folder that exited with an error, or a pipeline run of the project that
 * failed in the last day). Nothing goes to the network.
 */
import path from 'node:path'
import { projectSkillsFrom, type PromptContext, type PromptSkill } from '@shared/prompt-suggest'
import type { LocalTask } from '@shared/types'
import { agentSkillsCli } from './cli-shim'
import { status } from './git'
import { pipelineRuns } from './pipelines'
import { getProject } from './projects'
import { listTerminals } from './pty'
import { runScriptWorker } from './script-worker'
import { skillsInstalled } from './skills'
import { localTasks, readTaskMeta } from './tasks'

const TTL = 2 * 60_000
const DAY = 24 * 60 * 60_000
const cache = new Map<string, { at: number; skills: PromptSkill[] }>()

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

async function fromCli(projectPath: string): Promise<PromptSkill[] | undefined> {
  const cli = agentSkillsCli()
  if (!cli) return undefined
  const [manifest, project] = await Promise.all([
    runScriptWorker(cli, ['list', '--json'], 20_000),
    runScriptWorker(cli, ['project', 'list', '--project', projectPath, '--json'], 20_000)
  ])
  if (manifest.code !== 0 || project.code !== 0) return undefined
  const rows = parse(project.stdout)
  return rows === undefined ? undefined : projectSkillsFrom(parse(manifest.stdout), rows)
}

async function fromFolders(projectId: string): Promise<PromptSkill[]> {
  const state = await skillsInstalled(projectId)
  return state.skills
    .filter((s) => Object.values(s.installed).some(Boolean))
    .map((s) => ({ name: s.name, title: s.title, description: s.description }))
    .toSorted((a, b) => a.name.localeCompare(b.name))
}

export async function promptSkills(projectId: string): Promise<PromptSkill[]> {
  const project = getProject(projectId)
  const hit = cache.get(project.path)
  if (hit && Date.now() - hit.at < TTL) return hit.skills
  const skills = (await fromCli(project.path).catch(() => undefined)) ?? (await fromFolders(projectId).catch(() => []))
  cache.set(project.path, { at: Date.now(), skills })
  return skills
}

export function forgetPromptSkills(): void {
  cache.clear()
}

const same = (a: string, b: string): boolean => path.resolve(a) === path.resolve(b)

function findTask(tasks: LocalTask[], cwd: string, branch: string): LocalTask | undefined {
  const paneKey = listTerminals().find((t) => t.taskKey && same(t.cwd, cwd))?.taskKey
  if (paneKey) {
    const byPane = tasks.find((t) => t.key === paneKey)
    if (byPane) return byPane
  }
  const byWorktree = tasks.find((t) => {
    const worktree = readTaskMeta(t.dir)?.worktree
    return Boolean(worktree && same(worktree, cwd))
  })
  if (byWorktree) return byWorktree
  return branch ? tasks.find((t) => t.branch === branch) : undefined
}

function failingCheck(cwd: string, projectId?: string): PromptContext['failing'] {
  const pane = listTerminals()
    .filter((t) => t.kind === 'shell' && t.status === 'exited' && (t.exitCode ?? 0) !== 0 && same(t.cwd, cwd))
    .toSorted((a, b) => b.startedAt.localeCompare(a.startedAt))[0]
  if (pane) return { title: pane.title, kind: 'terminal' }
  if (!projectId) return undefined
  const since = Date.now() - DAY
  const run = pipelineRuns()
    .filter(
      (r) => r.projectId === projectId && r.status === 'failed' && Date.parse(r.finishedAt || r.startedAt) > since
    )
    .toSorted((a, b) => (b.finishedAt || b.startedAt).localeCompare(a.finishedAt || a.startedAt))[0]
  return run ? { title: run.goal, kind: 'pipeline' } : undefined
}

export async function promptContext(opts: { projectId?: string; cwd: string }): Promise<PromptContext> {
  const git = await status(opts.cwd).catch(() => undefined)
  const changes = git?.files.length ?? 0
  const failing = failingCheck(opts.cwd, opts.projectId)
  let task: PromptContext['task']
  if (opts.projectId) {
    const project = getProject(opts.projectId)
    const found = findTask(
      localTasks(opts.projectId).filter((t) => t.stage !== 'gotowe'),
      opts.cwd,
      git?.branch ?? ''
    )
    if (found)
      task = {
        key: found.key,
        title: found.title,
        stage: found.stage,
        dir: path.relative(project.path, found.dir).replace(/\\/g, '/')
      }
  }
  return { changes, ...(task ? { task } : {}), ...(failing ? { failing } : {}) }
}
