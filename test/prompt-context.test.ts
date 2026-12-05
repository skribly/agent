/*
 * Tests for the main-process side of the prompt suggestions (src/main/services/prompt-context.ts), with git, panes,
 * pipelines, tasks and the agent-skills CLI replaced by stand-ins: the task of a folder is found by its pane, then its
 * worktree, then its branch; a finished task is never offered; a failing check is a shell pane of the same folder that
 * exited with an error or a pipeline run of the project that failed in the last day; the skills come from the CLI,
 * fall back to the installed folders when the CLI fails, are kept for two minutes per project and are forgotten when
 * skills change; the two CLI calls run together.
 */
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LocalTask, PipelineRun, TerminalInfo } from '@shared/types'

const root = path.resolve('/work/repo')
const state = {
  terminals: [] as Partial<TerminalInfo>[],
  runs: [] as Partial<PipelineRun>[],
  tasks: [] as LocalTask[],
  meta: new Map<string, { worktree?: string }>(),
  branch: 'main',
  files: 0,
  cli: '/skills/cli/agent-skills.mjs' as string | undefined,
  cliCode: 0
}
const worker = vi.fn<(script: string, args: readonly string[]) => Promise<{ code: number; stdout: string }>>()
const installed = vi.fn<() => Promise<object>>()

vi.mock('../src/main/services/cli-shim', () => ({ agentSkillsCli: () => state.cli }))
vi.mock('../src/main/services/git', () => ({
  status: async () => ({ branch: state.branch, files: Array.from({ length: state.files }, () => ({})) })
}))
vi.mock('../src/main/services/pipelines', () => ({ pipelineRuns: () => state.runs }))
vi.mock('../src/main/services/projects', () => ({ getProject: (id: string) => ({ id, path: root }) }))
vi.mock('../src/main/services/pty', () => ({ listTerminals: () => state.terminals }))
vi.mock('../src/main/services/script-worker', () => ({ runScriptWorker: worker }))
vi.mock('../src/main/services/skills', () => ({ skillsInstalled: installed }))
vi.mock('../src/main/services/tasks', () => ({
  localTasks: () => state.tasks,
  readTaskMeta: (dir: string) => state.meta.get(dir)
}))

const { forgetPromptSkills, promptContext, promptSkills } = await import('../src/main/services/prompt-context')

const task = (key: string, extra: Partial<LocalTask> = {}): LocalTask => ({
  key,
  projectId: 'p1',
  title: `Task ${key}`,
  stage: 'implementacja',
  dir: path.join(root, '.skribly', 'tasks', key),
  updated: '2026-11-19',
  ...extra
})

const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

beforeEach(() => {
  state.terminals = []
  state.runs = []
  state.tasks = []
  state.meta = new Map()
  state.branch = 'main'
  state.files = 0
  state.cli = '/skills/cli/agent-skills.mjs'
  state.cliCode = 0
  worker.mockReset()
  installed.mockReset()
})

describe('promptContext', () => {
  it('finds the task by its pane first, then by its worktree, then by its branch', async () => {
    const wt = path.resolve('/work/wt-2')
    state.tasks = [task('T-1', { branch: 'task/t-1' }), task('T-2'), task('T-3')]
    state.meta.set(task('T-2').dir, { worktree: wt })
    state.branch = 'task/t-1'
    state.terminals = [{ kind: 'claude', cwd: root, taskKey: 'T-3', status: 'working', startedAt: ago(0) }]

    expect((await promptContext({ projectId: 'p1', cwd: root })).task?.key).toBe('T-3')
    state.terminals = []
    expect((await promptContext({ projectId: 'p1', cwd: wt })).task?.key).toBe('T-2')
    const found = await promptContext({ projectId: 'p1', cwd: root })
    expect(found.task).toEqual({ key: 'T-1', title: 'Task T-1', stage: 'implementacja', dir: '.skribly/tasks/T-1' })
  })

  it('never offers a finished task and gives no task without a project', async () => {
    state.tasks = [task('T-1', { branch: 'main', stage: 'gotowe' })]
    expect((await promptContext({ projectId: 'p1', cwd: root })).task).toBeUndefined()
    state.tasks = [task('T-1', { branch: 'main' })]
    expect((await promptContext({ cwd: root })).task).toBeUndefined()
  })

  it('counts the changed files of git status', async () => {
    state.files = 4
    expect((await promptContext({ projectId: 'p1', cwd: root })).changes).toBe(4)
  })

  it('names the newest shell pane of the folder that exited with an error', async () => {
    state.terminals = [
      { kind: 'shell', title: 'old', cwd: root, status: 'exited', exitCode: 1, startedAt: ago(60_000) },
      { kind: 'shell', title: 'npm test', cwd: root, status: 'exited', exitCode: 2, startedAt: ago(1_000) },
      { kind: 'shell', title: 'ok', cwd: root, status: 'exited', exitCode: 0, startedAt: ago(0) },
      { kind: 'shell', title: 'elsewhere', cwd: '/other', status: 'exited', exitCode: 1, startedAt: ago(0) },
      { kind: 'claude', title: 'agent', cwd: root, status: 'exited', exitCode: 1, startedAt: ago(0) }
    ]
    expect((await promptContext({ projectId: 'p1', cwd: root })).failing).toEqual({
      title: 'npm test',
      kind: 'terminal'
    })
  })

  it('falls back to a pipeline run of the project that failed in the last day', async () => {
    const day = 24 * 60 * 60_000
    state.runs = [
      { projectId: 'p1', goal: 'too old', status: 'failed', startedAt: ago(2 * day), finishedAt: ago(day + 1_000) },
      { projectId: 'p2', goal: 'other project', status: 'failed', startedAt: ago(1_000) },
      { projectId: 'p1', goal: 'passed', status: 'done', startedAt: ago(1_000) },
      { projectId: 'p1', goal: 'lint', status: 'failed', startedAt: ago(10_000), finishedAt: ago(5_000) }
    ]
    expect((await promptContext({ projectId: 'p1', cwd: root })).failing).toEqual({ title: 'lint', kind: 'pipeline' })
    expect((await promptContext({ cwd: root })).failing).toBeUndefined()
  })
})

describe('promptSkills', () => {
  it('reads the CLI with argument arrays, keeps the answer two minutes and falls back to the folders', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      worker.mockImplementation(async (_script, args) => ({
        code: 0,
        stdout: JSON.stringify(
          args[0] === 'list'
            ? { skills: [{ name: 'review', title: 'Review', description: 'Reviews the diff' }] }
            : { rows: [{ name: 'review', installed: true }] }
        )
      }))
      expect(await promptSkills('p1')).toEqual([{ name: 'review', title: 'Review', description: 'Reviews the diff' }])
      expect(worker.mock.calls.map((call) => call[1])).toEqual([
        ['list', '--json'],
        ['project', 'list', '--project', root, '--json']
      ])
      await promptSkills('p1')
      expect(worker).toHaveBeenCalledTimes(2)

      vi.setSystemTime(Date.now() + 2 * 60_000 + 1)
      worker.mockResolvedValue({ code: 1, stdout: '' })
      installed.mockResolvedValue({
        skills: [
          { name: 'task', title: 'Task', description: 'Runs a task', installed: { claude: true } },
          { name: 'off', title: 'Off', description: '', installed: { claude: false } }
        ]
      })
      expect(await promptSkills('p1')).toEqual([{ name: 'task', title: 'Task', description: 'Runs a task' }])
    } finally {
      vi.useRealTimers()
    }
  })

  it('starts both CLI calls together and asks again after skills change', async () => {
    forgetPromptSkills()
    worker.mockReset()
    let started = 0
    const release: Array<() => void> = []
    worker.mockImplementation(
      (_script, args) =>
        new Promise((resolve) => {
          started += 1
          release.push(() =>
            resolve({
              code: 0,
              stdout: JSON.stringify(
                args[0] === 'list'
                  ? { skills: [{ name: 'spec', title: 'Spec', description: 'Writes a spec' }] }
                  : { rows: [{ name: 'spec', installed: true }] }
              )
            })
          )
        })
    )
    const first = promptSkills('p1')
    await vi.waitFor(() => expect(started).toBe(2))
    for (const go of release.splice(0)) go()
    expect(await first).toEqual([{ name: 'spec', title: 'Spec', description: 'Writes a spec' }])
    await promptSkills('p1')
    expect(worker).toHaveBeenCalledTimes(2)
    forgetPromptSkills()
    const second = promptSkills('p1')
    await vi.waitFor(() => expect(started).toBe(4))
    for (const go of release.splice(0)) go()
    await second
    expect(worker).toHaveBeenCalledTimes(4)
  })
})
