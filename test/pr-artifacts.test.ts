/*
 * Tests the list of build artifacts of a pull request: the parsing of the GitHub answers, the calls made through a
 * fake gh (which commit, which runs, in which repository and on which server), and the errors a person can meet.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseArtifactRuns, parseArtifacts, parseArtifactSource } from '../src/shared/pr-artifacts'

type Result = { code: number; stdout: string; stderr: string }
const run = vi.fn<(cmd: string, args: string[], opts: unknown) => Promise<Result>>()
const which = vi.fn<(name: string) => string | undefined>()
const guard = vi.fn<(scope: string) => void>()

vi.mock('../src/main/env', () => ({ run, which }))
vi.mock('../src/main/services/network', () => ({ guard }))
vi.mock('../src/main/services/gh-account', () => ({ ghRun: run }))
vi.mock('../src/main/services/commit', () => ({ stripTrailers: (text: string) => text }))
vi.mock('../src/main/services/projects', () => ({ getProject: () => ({ path: '/repo', config: {} }) }))

const { prArtifacts } = await import('../src/main/services/pr-artifacts')

const SHA = 'a'.repeat(40)
const ok = (value: unknown): Result => ({ code: 0, stdout: JSON.stringify(value), stderr: '' })
const source = { host: 'github.com', repo: 'o/r', sha: SHA }

beforeEach(() => {
  vi.clearAllMocks()
  run.mockReset()
  which.mockReturnValue('/usr/bin/gh')
})

describe('parsing', () => {
  it('takes the server, the repository and the commit from the pull request', () => {
    expect(parseArtifactSource({ url: 'https://github.com/o/r/pull/7', headRefOid: SHA })).toEqual(source)
    expect(parseArtifactSource({ url: 'https://ghe.example.test/o/r/pull/7', headRefOid: SHA })?.host).toBe(
      'ghe.example.test'
    )
    expect(parseArtifactSource({ url: 'https://github.com/o/r/pull/7', headRefOid: 'main&x=1' })).toBeUndefined()
    expect(parseArtifactSource({ url: 'https://github.com/o/r/issues/7', headRefOid: SHA })).toBeUndefined()
    expect(parseArtifactSource(null)).toBeUndefined()
  })

  it('drops broken rows and builds the address itself', () => {
    expect(parseArtifactRuns({ workflow_runs: [{ id: 5, name: 'CI' }, { id: '6' }, null] })).toEqual([
      { id: 5, name: 'CI' }
    ])
    expect(parseArtifactRuns({})).toEqual([])
    const rows = parseArtifacts(
      {
        artifacts: [
          { id: 9, name: 'app', size_in_bytes: 10, expired: false, expires_at: '2027-01-05T10:00:00Z', url: 'evil:' },
          { id: 10, name: 'old', expired: true },
          { id: 11 },
          { name: 'no id' }
        ]
      },
      source,
      { id: 5, name: 'CI' }
    )
    expect(rows).toEqual([
      {
        id: 9,
        name: 'app',
        size: 10,
        expired: false,
        expiresAt: '2027-01-05T10:00:00Z',
        workflow: 'CI',
        url: 'https://github.com/o/r/actions/runs/5/artifacts/9'
      },
      {
        id: 10,
        name: 'old',
        size: 0,
        expired: true,
        workflow: 'CI',
        url: 'https://github.com/o/r/actions/runs/5/artifacts/10'
      }
    ])
  })
})

describe('reading through gh', () => {
  it('asks for the runs of the last commit and the artifacts of each run', async () => {
    run
      .mockResolvedValueOnce(ok({ url: 'https://github.com/o/r/pull/7', headRefOid: SHA }))
      .mockResolvedValueOnce(
        ok({
          workflow_runs: [
            { id: 5, name: 'CI' },
            { id: 6, name: 'Docs' }
          ]
        })
      )
      .mockResolvedValueOnce(ok({ artifacts: [{ id: 9, name: 'app' }] }))
      .mockResolvedValueOnce(ok({ artifacts: [{ id: 10, name: 'site' }] }))
    const rows = await prArtifacts('p', 7)
    expect(rows.map((r) => [r.workflow, r.name])).toEqual([
      ['CI', 'app'],
      ['Docs', 'site']
    ])
    expect(run.mock.calls.map((c) => c[1].at(-1))).toEqual([
      'url,headRefOid',
      `repos/o/r/actions/runs?head_sha=${SHA}&per_page=20`,
      'repos/o/r/actions/runs/5/artifacts?per_page=100',
      'repos/o/r/actions/runs/6/artifacts?per_page=100'
    ])
    expect(run.mock.calls[1]?.[1].slice(0, 3)).toEqual(['api', '--hostname', 'github.com'])
    expect(guard).toHaveBeenCalledWith('pull-requests')
  })

  it('says what went wrong', async () => {
    await expect(prArtifacts('p', -1)).rejects.toThrow('Niepoprawny numer')
    run.mockResolvedValueOnce({ code: 1, stdout: '', stderr: 'HTTP 403' })
    await expect(prArtifacts('p', 7)).rejects.toThrow('HTTP 403')
    run.mockResolvedValueOnce({ code: 0, stdout: 'not json', stderr: '' })
    await expect(prArtifacts('p', 7)).rejects.toThrow('artefaktów')
    which.mockReturnValue(undefined)
    await expect(prArtifacts('p', 7)).rejects.toThrow('GitHub CLI')
  })
})
