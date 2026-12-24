/*
 * Tests the draft, amend and ready helpers for pull requests and merge requests with fake gh, glab and git tools:
 * a draft adds the CLI draft flag, the open request is read only while it is open, an amend refuses an empty title
 * and falls back to the title for an empty body, and a failed CLI call surfaces its own error text.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Result = { code: number; stdout: string; stderr: string }
const run = vi.fn<(cmd: string, args: string[], opts: unknown) => Promise<Result>>()
const which = vi.fn<(name: string) => string | undefined>()
const guard = vi.fn<(scope: string) => void>()

vi.mock('../src/main/env', () => ({ run, which }))
vi.mock('../src/main/services/network', () => ({ guard }))
vi.mock('../src/main/services/gh-account', () => ({
  ghRun: (gh: string, args: string[], opts: { cwd: string; timeout: number }) => run(gh, args, opts)
}))
vi.mock('../src/main/services/commit', () => ({ stripTrailers: (text: string) => text }))
vi.mock('../src/main/services/projects', () => ({
  getProject: () => ({ path: '/repo', config: { baseBranch: 'develop' } })
}))

const github = await import('../src/main/services/github')
const gitlab = await import('../src/main/services/gitlab')

const ok = (stdout = ''): Result => ({ code: 0, stdout, stderr: '' })
const fail = (stderr: string): Result => ({ code: 1, stdout: '', stderr })
const argsOf = (call: number): string[] => run.mock.calls[call]?.[1] ?? []

beforeEach(() => {
  vi.clearAllMocks()
  which.mockImplementation((name) => `/usr/bin/${name}`)
})

describe('pull request drafts', () => {
  it('adds --draft only when asked', async () => {
    run.mockResolvedValue(ok('https://github.com/o/r/pull/7'))
    await github.ghPrCreate('p', 'Title', 'Body', true)
    expect(argsOf(0)).toEqual(['pr', 'create', '--title', 'Title', '--body', 'Body', '--draft', '--base', 'develop'])
    await github.ghPrCreate('p', 'Title', '')
    expect(argsOf(1)).toEqual(['pr', 'create', '--title', 'Title', '--body', 'Title', '--base', 'develop'])
    expect(guard).toHaveBeenCalledWith('pull-requests')
  })

  it('creates a GitLab draft from the last commit', async () => {
    run
      .mockResolvedValueOnce(ok('Add pools\n\nWhy it helps'))
      .mockResolvedValueOnce(ok('https://gitlab.com/o/r/-/merge_requests/3'))
    await expect(gitlab.glabMrCreate('p', true)).resolves.toEqual({
      url: 'https://gitlab.com/o/r/-/merge_requests/3',
      created: true
    })
    expect(argsOf(1)).toEqual([
      'mr',
      'create',
      '--yes',
      '--title',
      'Add pools',
      '--description',
      'Why it helps',
      '--draft',
      '--target-branch',
      'develop'
    ])
  })
})

describe('current request', () => {
  it('reads an open GitHub pull request and ignores closed or broken output', async () => {
    const pr = { url: 'https://github.com/o/r/pull/7', state: 'OPEN', title: 'T', body: 'B', isDraft: true }
    run.mockResolvedValueOnce(ok(JSON.stringify(pr)))
    await expect(github.ghPrCurrent('p')).resolves.toEqual({ url: pr.url, title: 'T', body: 'B', draft: true })
    run.mockResolvedValueOnce(ok(JSON.stringify({ ...pr, state: 'MERGED' })))
    await expect(github.ghPrCurrent('p')).resolves.toBeNull()
    run.mockResolvedValueOnce(ok('not json'))
    await expect(github.ghPrCurrent('p')).resolves.toBeNull()
    run.mockResolvedValueOnce(fail('no pull requests found'))
    await expect(github.ghPrCurrent('p')).resolves.toBeNull()
    which.mockReturnValue(undefined)
    await expect(github.ghPrCurrent('p')).resolves.toBeNull()
  })

  it('reads an open GitLab merge request', async () => {
    const mr = { web_url: 'https://gitlab.com/o/r/-/merge_requests/3', state: 'opened', title: 'T', draft: false }
    run.mockResolvedValueOnce(ok(JSON.stringify(mr)))
    await expect(gitlab.glabMrCurrent('p')).resolves.toEqual({ url: mr.web_url, title: 'T', body: '', draft: false })
    run.mockResolvedValueOnce(ok(JSON.stringify({ ...mr, state: 'merged' })))
    await expect(gitlab.glabMrCurrent('p')).resolves.toBeNull()
  })
})

describe('amend and ready', () => {
  it('refuses an empty title without running the CLI', async () => {
    await expect(github.ghPrAmend('p', { title: '  ', body: 'x' })).rejects.toThrow('Brak tytułu pull requesta.')
    await expect(gitlab.glabMrAmend('p', { title: '', body: 'x' })).rejects.toThrow('Brak tytułu merge requesta.')
    expect(run).not.toHaveBeenCalled()
  })

  it('edits the title and uses the title for an empty body', async () => {
    run.mockResolvedValue(ok())
    await github.ghPrAmend('p', { title: ' New ', body: ' ' })
    expect(argsOf(0)).toEqual(['pr', 'edit', '--title', 'New', '--body', 'New'])
    await gitlab.glabMrAmend('p', { title: 'New', body: 'Text' })
    expect(argsOf(1)).toEqual(['mr', 'update', '--yes', '--title', 'New', '--description', 'Text'])
  })

  it('marks a draft ready and passes CLI errors through', async () => {
    run.mockResolvedValueOnce(ok())
    await github.ghPrReady('p')
    expect(argsOf(0)).toEqual(['pr', 'ready'])
    run.mockResolvedValueOnce(fail('not a draft'))
    await expect(gitlab.glabMrReady('p')).rejects.toThrow('not a draft')
    run.mockResolvedValueOnce(fail(''))
    await expect(github.ghPrAmend('p', { title: 'T', body: '' })).rejects.toThrow(
      'Nie udało się zmienić pull requesta.'
    )
  })
})
