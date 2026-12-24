/*
 * Tests the choice of the GitHub CLI account for a repository with a fake gh: one account changes nothing, the owner
 * of origin wins, then the active account that can push, another that can push and one that can only read. It also
 * tests an SSH alias, an enterprise server, a preset token, the short memory and that the token stays in the
 * environment of the gh process.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Result = { code: number; stdout: string; stderr: string }
type Opts = { env?: Record<string, string> }
const run = vi.fn<(cmd: string, args: string[], opts: Opts) => Promise<Result>>()
const guard = vi.fn<(scope: string) => void>()

vi.mock('../src/main/env', () => ({ run, which: () => '/usr/bin/gh' }))
vi.mock('../src/main/services/network', () => ({ guard }))

const { ghChoice, ghRun, parseAccounts } = await import('../src/main/services/gh-account')

const ok = (stdout = ''): Result => ({ code: 0, stdout, stderr: '' })
const fail = (): Result => ({ code: 1, stdout: '', stderr: 'HTTP 404' })
const secret = (login: string): string => ['token', 'of', login].join('-')

interface World {
  origin: string
  logins: string[]
  push?: string[]
  read?: string[]
  host?: string
}

const world = ({ origin, logins, push = [], read = [], host = 'github.com' }: World): void => {
  run.mockImplementation(async (_cmd, args, opts) => {
    if (args[0] === 'remote') return ok(`${origin}\n`)
    if (args[1] === 'status')
      return ok(
        JSON.stringify({ hosts: { [host]: logins.map((login, i) => ({ login, active: i === 0, state: 'success' })) } })
      )
    if (args[1] === 'token') return ok(`${secret(args.at(-1) ?? '')}\n`)
    if (args[0] === 'api') {
      const token = opts.env?.GH_TOKEN ?? opts.env?.GH_ENTERPRISE_TOKEN
      const login = logins.find((name) => secret(name) === token) ?? logins[0] ?? ''
      if (push.includes(login)) return ok('true\n')
      return read.includes(login) ? ok('false\n') : fail()
    }
    return ok('done')
  })
}

const calls = (word: string): number => run.mock.calls.filter((c) => c[1].includes(word)).length

beforeEach(() => {
  run.mockReset()
  guard.mockReset()
  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN'])
    vi.stubEnv(name, '')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('parseAccounts', () => {
  it('puts the active account first and drops broken and signed-out rows', () => {
    const hosts = {
      'GitHub.com': [
        { login: 'one', active: false, state: 'success' },
        { login: 'two', active: true, state: 'success' },
        { login: 'gone', state: 'error' },
        { login: '--flag', state: 'success' },
        null
      ],
      broken: 'x'
    }
    expect([...parseAccounts(JSON.stringify({ hosts }))]).toEqual([
      [
        'github.com',
        [
          { login: 'two', active: true },
          { login: 'one', active: false }
        ]
      ]
    ])
    expect(parseAccounts('unknown flag: --json').size).toBe(0)
    expect(parseAccounts('null').size).toBe(0)
  })
})

describe('ghChoice', () => {
  it('changes nothing for one account', async () => {
    world({ origin: 'https://github.com/acme/single.git', logins: ['work'] })
    const choice = await ghChoice('/repo')
    expect(choice.login).toBeUndefined()
    expect(choice.env).not.toHaveProperty('GH_TOKEN')
    expect(calls('api')).toBe(0)
  })

  it('takes the account that owns the repository', async () => {
    world({ origin: 'git@github.com:Home/own.git', logins: ['work', 'home'], push: ['work'] })
    const choice = await ghChoice('/repo')
    expect(choice.login).toBe('home')
    expect(choice.env.GH_TOKEN).toBe(secret('home'))
    expect(calls('api')).toBe(0)
  })

  it('keeps the active account when it can push', async () => {
    world({ origin: 'https://github.com/acme/active.git', logins: ['work', 'home'], push: ['work', 'home'] })
    const choice = await ghChoice('/repo')
    expect(choice.login).toBe('work')
    expect(choice.env).not.toHaveProperty('GH_TOKEN')
  })

  it('prefers an account that can push to one that can only read', async () => {
    world({ origin: 'https://github.com/acme/push.git', logins: ['work', 'home'], read: ['work'], push: ['home'] })
    expect((await ghChoice('/repo')).login).toBe('home')
    world({ origin: 'https://github.com/acme/read.git', logins: ['work', 'home'], read: ['home'] })
    expect((await ghChoice('/repo')).login).toBe('home')
    world({ origin: 'https://github.com/acme/none.git', logins: ['work', 'home'] })
    const none = await ghChoice('/repo')
    expect(none.login).toBe('work')
    expect(none.env).not.toHaveProperty('GH_TOKEN')
  })

  it('understands an SSH alias and uses the enterprise variable on another server', async () => {
    world({ origin: 'git@github-home:home/alias.git', logins: ['work', 'home'] })
    expect((await ghChoice('/repo')).login).toBe('home')
    world({ origin: 'https://git.example.test/home/x.git', logins: ['work', 'home'], host: 'git.example.test' })
    const { env } = await ghChoice('/repo')
    expect(env.GH_ENTERPRISE_TOKEN).toBe(secret('home'))
    expect(env).not.toHaveProperty('GH_TOKEN')
  })

  it('leaves a token set by the person alone', async () => {
    vi.stubEnv('GH_TOKEN', secret('person'))
    world({ origin: 'https://github.com/home/preset.git', logins: ['work', 'home'] })
    expect((await ghChoice('/repo')).login).toBeUndefined()
    expect(run).not.toHaveBeenCalled()
  })

  it('remembers the choice for five minutes and forgets a failed one', async () => {
    vi.useFakeTimers()
    world({ origin: 'https://github.com/home/memory.git', logins: ['work', 'home'] })
    await Promise.all([ghChoice('/repo'), ghChoice('/repo')])
    expect(calls('status')).toBe(1)
    vi.advanceTimersByTime(6 * 60_000)
    await ghChoice('/repo')
    expect(calls('status')).toBe(2)
    guard.mockImplementationOnce(() => {
      throw new Error('off')
    })
    vi.advanceTimersByTime(6 * 60_000)
    await expect(ghChoice('/repo')).rejects.toThrow('off')
    expect((await ghChoice('/repo')).login).toBe('home')
  })
})

describe('ghRun', () => {
  it('gives the token to gh through the environment only', async () => {
    world({ origin: 'https://github.com/home/run.git', logins: ['work', 'home'] })
    await ghRun('/usr/bin/gh', ['pr', 'list'], { cwd: '/repo', timeout: 1 })
    const last = run.mock.calls.at(-1)
    expect(last?.[1]).toEqual(['pr', 'list'])
    expect(last?.[2].env?.GH_TOKEN).toBe(secret('home'))
    expect(run.mock.calls.flatMap((c) => c[1]).join(' ')).not.toContain(secret('home'))
  })
})
