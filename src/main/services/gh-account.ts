/*
 * Picks the GitHub CLI account for a repository when gh is signed in to several. The account named like the owner of
 * origin wins, then the active one if it can push, then another that can push, then one that can at least read, and
 * otherwise gh keeps its active account. With one account, with GH_TOKEN set by the person or with an older gh that
 * cannot list accounts as JSON, nothing changes. The token of a chosen account comes from gh itself, lives in memory
 * for a few minutes and goes only into the environment of the gh process: never to disk, to a log or to the window.
 */
import { parseRemote } from '@shared/merge-request'
import { run, which, type RunResult } from '../env'
import { untilSequential } from '../sequential'
import { guard } from './network'

export const GH_ENV = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' }

export interface GhChoice {
  login?: string
  env: Record<string, string>
}

interface Account {
  login: string
  active: boolean
}

const KEEP_MS = 5 * 60_000
const LOGIN = /^\w[\w-]{0,99}$/
const PRESET = ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']
const cache = new Map<string, { at: number; choice: Promise<GhChoice> }>()

export function parseAccounts(stdout: string): Map<string, Account[]> {
  const out = new Map<string, Account[]>()
  let hosts: unknown
  try {
    hosts = (JSON.parse(stdout) as { hosts?: unknown } | null)?.hosts
  } catch {
    return out
  }
  if (!hosts || typeof hosts !== 'object') return out
  for (const [host, rows] of Object.entries(hosts)) {
    if (!Array.isArray(rows)) continue
    const accounts = (rows as ({ login?: unknown; active?: unknown; state?: unknown } | null)[]).flatMap((row) =>
      row && typeof row.login === 'string' && LOGIN.test(row.login) && row.state === 'success'
        ? [{ login: row.login, active: row.active === true }]
        : []
    )
    out.set(
      host.toLowerCase(),
      accounts.toSorted((a, b) => Number(b.active) - Number(a.active))
    )
  }
  return out
}

const tokenEnv = (host: string, token: string): Record<string, string> =>
  host === 'github.com' || host.endsWith('.ghe.com') ? { GH_TOKEN: token } : { GH_ENTERPRISE_TOKEN: token }

async function choose(gh: string, remote: string): Promise<GhChoice> {
  const plain: GhChoice = { env: GH_ENV }
  const ref = parseRemote(remote)
  if (!ref) return plain
  guard('pull-requests')
  const status = await run(gh, ['auth', 'status', '--json', 'hosts'], { timeout: 15_000, env: GH_ENV })
  const hosts = parseAccounts(status.stdout)
  const host = hosts.has(ref.host) ? ref.host : hosts.size === 1 ? [...hosts.keys()][0] : undefined
  const accounts = (host && hosts.get(host)) || []
  if (!host || accounts.length < 2) return plain

  const envOf = async (account: Account): Promise<Record<string, string> | undefined> => {
    if (account.active) return GH_ENV
    const r = await run(gh, ['auth', 'token', '--hostname', host, '--user', account.login], {
      timeout: 15_000,
      env: GH_ENV
    })
    const token = r.code === 0 ? r.stdout.trim() : ''
    return token ? { ...GH_ENV, ...tokenEnv(host, token) } : undefined
  }

  const owner = ref.path.split('/')[0]?.toLowerCase()
  const own = accounts.find((a) => a.login.toLowerCase() === owner)
  const ownEnv = own && (await envOf(own))
  if (own && ownEnv) return { login: own.login, env: ownEnv }

  let reader: GhChoice | undefined
  let writer: GhChoice | undefined
  await untilSequential(accounts, async (account) => {
    const env = await envOf(account)
    if (!env) return false
    const r = await run(gh, ['api', '--hostname', host, `repos/${ref.path}`, '--jq', '.permissions.push'], {
      timeout: 15_000,
      env
    })
    if (r.code !== 0) return false
    reader ??= { login: account.login, env }
    if (r.stdout.trim() !== 'true') return false
    writer = { login: account.login, env }
    return true
  })
  return writer ?? reader ?? { login: accounts.find((a) => a.active)?.login, env: GH_ENV }
}

export async function ghChoice(cwd: string): Promise<GhChoice> {
  const gh = which('gh')
  if (!gh || PRESET.some((name) => process.env[name])) return { env: GH_ENV }
  const origin = await run('git', ['remote', 'get-url', 'origin'], { cwd })
  const remote = origin.code === 0 ? origin.stdout.trim() : ''
  if (!remote) return { env: GH_ENV }
  const kept = cache.get(remote)
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.choice
  const choice = choose(gh, remote)
  cache.set(remote, { at: Date.now(), choice })
  void choice.catch(() => cache.delete(remote))
  return choice
}

export async function ghRun(gh: string, args: string[], opts: { cwd: string; timeout: number }): Promise<RunResult> {
  const { env } = await ghChoice(opts.cwd)
  return run(gh, args, { ...opts, env })
}
