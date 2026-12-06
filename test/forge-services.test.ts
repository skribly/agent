/*
 * Tests the main-process forge routing and merge request links with fake git, GitHub and GitLab tools: a GitLab
 * origin goes to glab and anything else to gh, a project without an origin falls back to gh, and the task merge
 * request link reports a missing branch, a missing remote and an unknown forge instead of opening a wrong page.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const run = vi.fn<(cmd: string, args: string[], opts: unknown) => Promise<{ code: number; stdout: string }>>()
const git = vi.fn<(cwd: string, args: string[]) => Promise<string>>()
let branch: string | undefined = 'feat/pools'
type Fn = (projectId?: string) => Promise<unknown>
const gh = { ghInfo: vi.fn<Fn>(), ghPrView: vi.fn<Fn>(), ghPrCreate: vi.fn<Fn>() }
const glab = { glabInfo: vi.fn<Fn>(), glabMrView: vi.fn<Fn>(), glabMrCreate: vi.fn<Fn>() }

vi.mock('../src/main/env', () => ({ run }))
vi.mock('../src/main/services/git', () => ({ git }))
vi.mock('../src/main/services/github', () => gh)
vi.mock('../src/main/services/gitlab', () => glab)
vi.mock('../src/main/services/projects', () => ({
  getProject: () => ({ path: '/repo', config: { baseBranch: 'develop' } })
}))
vi.mock('../src/main/services/tasks', () => ({
  taskDir: (path: string, key: string) => `${path}/.tasks/${key}`,
  readTaskMeta: () => (branch ? { branch } : undefined)
}))

const { forgePrCreate, forgePrInfo, forgePrView, projectForge } = await import('../src/main/services/forge-pr')
const { taskMergeRequest } = await import('../src/main/services/merge-request')

beforeEach(() => {
  vi.clearAllMocks()
  branch = 'feat/pools'
  gh.ghInfo.mockResolvedValue({ installed: true })
  glab.glabInfo.mockResolvedValue({ installed: true })
})

const origin = (code: number, stdout: string): void => {
  run.mockResolvedValue({ code, stdout })
}

describe('forge routing', () => {
  it('sends a GitLab origin to glab', async () => {
    origin(0, 'git@gitlab.com:team/app.git\n')
    expect(await projectForge('p')).toBe('gitlab')
    expect(await forgePrInfo('p')).toMatchObject({ forge: 'gitlab', tool: 'glab', installed: true })
    await forgePrView('p')
    await forgePrCreate('p')
    expect(glab.glabMrView).toHaveBeenCalledWith('p')
    expect(glab.glabMrCreate.mock.calls[0]?.[0]).toBe('p')
    expect(gh.ghPrCreate).not.toHaveBeenCalled()
  })

  it('sends GitHub, unknown hosts and projects without an origin to gh', async () => {
    origin(0, 'https://github.com/o/r.git')
    expect(await forgePrInfo('p')).toMatchObject({ forge: 'github', tool: 'gh' })
    origin(0, 'https://git.example.org/o/r.git')
    expect(await projectForge('p')).toBeUndefined()
    await forgePrCreate('p')
    origin(128, '')
    expect(await projectForge('p')).toBeUndefined()
    await forgePrView('p')
    expect(gh.ghPrCreate.mock.calls[0]?.[0]).toBe('p')
    expect(gh.ghPrView).toHaveBeenCalledWith('p')
  })

  it('does not run git without a project', async () => {
    expect(await projectForge()).toBeUndefined()
    expect(await forgePrInfo()).toMatchObject({ forge: 'github' })
    expect(run).not.toHaveBeenCalled()
  })
})

describe('task merge request link', () => {
  it('builds a link from the task branch to the base branch', async () => {
    git.mockResolvedValue('git@github.com:o/r.git\n')
    const info = await taskMergeRequest({ projectId: 'p', key: 'T-1', text: 'Add pools\n\nWhy and how.' })
    expect(info.reason).toBeUndefined()
    expect(info.url).toContain('https://github.com/o/r/compare/develop...feat/pools?expand=1')
    expect(info.url).toContain('title=Add%20pools')
  })

  it('reports a missing branch, remote or forge', async () => {
    branch = undefined
    expect(await taskMergeRequest({ projectId: 'p', key: 'T-1', text: '' })).toEqual({ reason: 'no-branch' })
    branch = 'feat/pools'
    git.mockRejectedValue(new Error('no origin'))
    expect(await taskMergeRequest({ projectId: 'p', key: 'T-1', text: '' })).toEqual({ reason: 'no-remote' })
    git.mockResolvedValue('https://git.example.org/o/r.git')
    expect(await taskMergeRequest({ projectId: 'p', key: 'T-1', text: '' })).toEqual({ reason: 'unknown-forge' })
  })
})
