/*
 * Tests the input checks of the GitHub pull request commands with a fake gh: a pull request number must be a
 * positive whole number and a new base a plain branch name, a bad value stops before gh runs, and a stack with one
 * bad number is refused before its first merge. The diff read for a review tour checks its number the same way.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Result = { code: number; stdout: string; stderr: string }
const run = vi.fn<(cmd: string, args: string[], opts: unknown) => Promise<Result>>()

vi.mock('../src/main/env', () => ({ run, which: (name: string) => `/usr/bin/${name}` }))
vi.mock('../src/main/services/network', () => ({ guard: vi.fn<(scope: string) => void>() }))
vi.mock('../src/main/services/gh-account', () => ({
  ghRun: (gh: string, args: string[], opts: { cwd: string; timeout: number }) => run(gh, args, opts)
}))
vi.mock('../src/main/services/commit', () => ({ stripTrailers: (text: string) => text }))
vi.mock('../src/main/services/projects', () => ({
  getProject: () => ({ path: '/repo', config: {} })
}))

const github = await import('../src/main/services/github')

beforeEach(() => {
  vi.clearAllMocks()
  run.mockResolvedValue({ code: 0, stdout: '', stderr: '' })
})

describe('pull request input', () => {
  it('accepts positive whole numbers only', () => {
    expect(github.prNumber(7)).toBe('7')
    for (const bad of [0, -1, 1.5, Number.NaN, '7', '--help', undefined, null])
      expect(() => github.prNumber(bad)).toThrow('Niepoprawny numer pull requesta.')
  })

  it('accepts plain branch names only', () => {
    expect(github.baseBranch('develop')).toBe('develop')
    expect(github.baseBranch('release/1.2')).toBe('release/1.2')
    for (const bad of ['', '-x', '--force', 'a b', 'a..b', 'a~1', 'x:y', '/a', 'a/', 'a.lock', 'a@{1}', 5])
      expect(() => github.baseBranch(bad)).toThrow('Niepoprawna nazwa gałęzi bazowej.')
  })

  it('stops before gh runs on a bad number or base', async () => {
    await expect(github.ghPrCheckout('p', Number('--help'))).rejects.toThrow('Niepoprawny numer pull requesta.')
    await expect(github.ghPrSetBase('p', 3, '--admin')).rejects.toThrow('Niepoprawna nazwa gałęzi bazowej.')
    expect(run).not.toHaveBeenCalled()
    await github.ghPrSetBase('p', 3, 'main')
    expect(run.mock.calls[0]?.[1]).toEqual(['pr', 'edit', '3', '--base', 'main'])
  })

  it('checks the number of the diff a review tour reads', async () => {
    await expect(github.ghPrDiff('p', Number.NaN)).rejects.toThrow('Niepoprawny numer pull requesta.')
    await expect(github.ghPrDiff('p', -4)).rejects.toThrow('Niepoprawny numer pull requesta.')
    expect(run).not.toHaveBeenCalled()
    await github.ghPrDiff('p', 12)
    expect(run.mock.calls[0]?.[1]).toEqual(['pr', 'diff', '12'])
  })

  it('refuses a stack with one bad number before the first merge', async () => {
    await expect(github.ghPrMergeStack('p', [3, 0], 'squash', 'main')).rejects.toThrow(
      'Niepoprawny numer pull requesta.'
    )
    await expect(github.ghPrRebaseStack('p', [3, -2])).rejects.toThrow('Niepoprawny numer pull requesta.')
    expect(run).not.toHaveBeenCalled()
  })
})
