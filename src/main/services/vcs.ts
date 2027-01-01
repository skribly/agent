/*
 * This service manages Git hosting accounts, repositories, and contribution data.
 * It uses provider APIs and command line tools for authentication and repository actions.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Project, VcsAccount, VcsAccountInput, VcsCliStatus, VcsKind, VcsRepo } from '@shared/types'
import {
  githubNoreply,
  mapGiteaHeatmap,
  mapGithubCalendar,
  mapGitlabCalendar,
  mapGitlabEvents,
  normalizeEmail,
  normalizeInstanceUrl,
  parseRepoLink,
  VCS_LABELS
} from '@shared/vcs'
import { emit } from '../bus'
import { startChild } from '../children'
import { run, which } from '../env'
import { removeTree } from './agent-fork'
import { getSecret, hasSecret, readJson, setSecret, writeJson } from '../store'
import { addProject } from './projects'
import { guard } from './network'
import { request } from './trackers/http'
import { saveAccount as saveTracker } from './trackers'

const hostRequest = <T>(url: string, init: Parameters<typeof request>[1] = {}): Promise<T> =>
  request<T>(url, { ...init, net: 'git-hosts' })

const CLI_ENV = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1', GLAB_NO_PROMPT: '1' }
const secretKey = (id: string) => `vcs:${id}`

type Stored = Omit<VcsAccount, 'hasSecret'>

const stored = (): Stored[] => readJson<Stored[]>('vcs-accounts', [])

export const listVcsAccounts = (): VcsAccount[] =>
  stored().map((a) => Object.assign({}, a, { hasSecret: hasSecret(secretKey(a.id)) }))

const compact = (list: Array<string | null | undefined>): string[] =>
  list.filter((v): v is string => typeof v === 'string' && v !== '')

const collect = async <T>(
  fetchPage: (page: number) => Promise<T[]>,
  pageSize: number,
  maxPages: number,
  page = 1,
  seen: T[] = []
): Promise<T[]> => {
  const list = await fetchPage(page)
  const out = [...seen, ...list]
  return list.length < pageSize || page >= maxPages ? out : collect(fetchPage, pageSize, maxPages, page + 1, out)
}

const collectLinked = async <P extends { next?: string }>(
  fetchPage: (next: string) => Promise<P>,
  first: string,
  maxPages: number,
  seen: P[] = []
): Promise<P[]> => {
  const page = await fetchPage(first)
  const out = [...seen, page]
  return page.next && out.length < maxPages ? collectLinked(fetchPage, page.next, maxPages, out) : out
}

const filterRepos = (list: VcsRepo[], q?: string) =>
  q?.trim()
    ? list.filter((r) => `${r.fullName} ${r.description || ''}`.toLowerCase().includes(q.trim().toLowerCase()))
    : list

interface GithubUser {
  login: string
  name?: string | null
  avatar_url?: string
  id: number
  email?: string | null
}

interface GithubRepoRaw {
  id: number
  full_name: string
  name: string
  description?: string | null
  private?: boolean
  clone_url: string
  html_url: string
  pushed_at?: string
  updated_at: string
}

interface GitlabUserRaw {
  username: string
  name?: string | null
  avatar_url?: string
  id: number
  email?: string | null
  public_email?: string | null
  commit_email?: string | null
}

interface GitlabRepoRaw {
  id: number
  path_with_namespace: string
  path: string
  description?: string | null
  visibility?: string
  http_url_to_repo: string
  web_url: string
  last_activity_at: string
}

interface BitbucketRepoRaw {
  uuid: string
  full_name: string
  name: string
  description?: string | null
  is_private?: boolean
  links?: { clone?: Array<{ name: string; href?: string }>; html?: { href?: string } }
  updated_on: string
}

interface BitbucketPage {
  values?: BitbucketRepoRaw[]
  next?: string
}

interface GiteaUser {
  login: string
  full_name?: string | null
  avatar_url?: string
  id: number
  email?: string | null
}

interface GiteaRepoRaw {
  id: number
  full_name: string
  name: string
  description?: string | null
  private?: boolean
  clone_url: string
  html_url: string
  updated_at: string
}

interface AzureRepoRaw {
  id: string
  name: string
  isDisabled?: boolean
  project?: { name?: string; visibility?: string }
  remoteUrl?: string
  webUrl: string
}

const host = (url: string) => new URL(url).host.toLowerCase()

interface Who {
  login: string
  name?: string
  avatarUrl?: string
  userId?: string
  emails: string[]
}

interface Platform {
  headers: Record<string, string>
  whoami(): Promise<Who>
  repos(query?: string): Promise<VcsRepo[]>
  contributions?(account: VcsAccount, since: Date): Promise<Map<string, number>>
  basic: [string, string]
}

const githubApi = (url: string) => (host(url) === 'github.com' ? 'https://api.github.com' : `${url}/api/v3`)
const githubGraphql = (url: string) =>
  host(url) === 'github.com' ? 'https://api.github.com/graphql' : `${url}/api/graphql`

export const GITHUB_CALENDAR_QUERY = `query($from: DateTime!, $to: DateTime!) { viewer { contributionsCollection(from: $from, to: $to) { contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } } } } }`

function platform(kind: VcsKind, url: string, token: string, username?: string): Platform {
  switch (kind) {
    case 'github': {
      const api = githubApi(url)
      const headers = {
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        Accept: 'application/vnd.github+json'
      }
      return {
        headers,
        basic: ['x-access-token', token],
        whoami: async () => {
          const u = await hostRequest<GithubUser>(`${api}/user`, { headers })
          const emails = await hostRequest<Array<{ email: string }>>(`${api}/user/emails`, { headers }).catch(
            () => [] as Array<{ email: string }>
          )
          return {
            login: u.login,
            name: u.name || undefined,
            avatarUrl: u.avatar_url,
            userId: String(u.id),
            emails: compact([u.email, ...emails.map((e) => e.email), ...githubNoreply(u.id, u.login)])
          }
        },
        repos: async (q) => {
          const raw = await collect(
            (page) =>
              hostRequest<GithubRepoRaw[]>(
                `${api}/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member&page=${page}`,
                { headers }
              ),
            100,
            5
          )
          const all: VcsRepo[] = raw.map((r) => ({
            id: String(r.id),
            fullName: r.full_name,
            name: r.name,
            description: r.description || undefined,
            private: Boolean(r.private),
            cloneUrl: r.clone_url,
            webUrl: r.html_url,
            updatedAt: r.pushed_at || r.updated_at
          }))
          return filterRepos(all, q)
        },
        contributions: async (_account, since) => {
          const body = {
            query: GITHUB_CALENDAR_QUERY,
            variables: { from: since.toISOString(), to: new Date().toISOString() }
          }
          const json = await hostRequest<Parameters<typeof mapGithubCalendar>[0]>(githubGraphql(url), {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
          })
          return mapGithubCalendar(json)
        }
      }
    }
    case 'gitlab': {
      const api = `${url}/api/v4`
      const headers = { Authorization: `Bearer ${token}` }
      return {
        headers,
        basic: ['oauth2', token],
        whoami: async () => {
          const u = await hostRequest<GitlabUserRaw>(`${api}/user`, { headers })
          const emails = await hostRequest<Array<{ email: string }>>(`${api}/user/emails`, { headers }).catch(
            () => [] as Array<{ email: string }>
          )
          return {
            login: u.username,
            name: u.name || undefined,
            avatarUrl: u.avatar_url,
            userId: String(u.id),
            emails: compact([u.email, u.public_email, u.commit_email, ...emails.map((e) => e.email)])
          }
        },
        repos: async (q) => {
          const search = q?.trim() ? `&search=${encodeURIComponent(q.trim())}` : ''
          const raw = await collect(
            (page) =>
              hostRequest<GitlabRepoRaw[]>(
                `${api}/projects?membership=true&simple=true&order_by=last_activity_at&per_page=100&page=${page}${search}`,
                { headers }
              ),
            100,
            3
          )
          return raw.map((r) => ({
            id: String(r.id),
            fullName: r.path_with_namespace,
            name: r.path,
            description: r.description || undefined,
            private: r.visibility !== 'public',
            cloneUrl: r.http_url_to_repo,
            webUrl: r.web_url,
            updatedAt: r.last_activity_at
          }))
        },
        contributions: async (account, since) => {
          const after = new Date(since.getTime() - 86_400_000).toISOString().slice(0, 10)
          try {
            const events = await collect(
              (page) =>
                hostRequest<Array<{ created_at?: unknown }>>(
                  `${api}/users/${account.userId}/events?after=${after}&per_page=100&page=${page}`,
                  { headers }
                ),
              100,
              40
            )
            return mapGitlabEvents(events)
          } catch (error) {
            if (host(url) !== 'gitlab.com') throw error
            return mapGitlabCalendar(
              await hostRequest<Record<string, number>>(`${url}/users/${account.login}/calendar.json`)
            )
          }
        }
      }
    }
    case 'bitbucket': {
      const api = 'https://api.bitbucket.org/2.0'
      const user = username || ''
      const headers = { Authorization: `Basic ${Buffer.from(`${user}:${token}`).toString('base64')}` }
      return {
        headers,
        basic: [user, token],
        whoami: async () => {
          const u = await hostRequest<{
            username?: string
            nickname?: string
            display_name?: string
            links?: { avatar?: { href?: string } }
            account_id?: string
            uuid?: string
          }>(`${api}/user`, { headers })
          const emails = await hostRequest<{ values?: Array<{ email?: string }> }>(`${api}/user/emails`, {
            headers
          }).catch(() => ({ values: [] as Array<{ email?: string }> }))
          return {
            login: u.username || u.nickname || user,
            name: u.display_name,
            avatarUrl: u.links?.avatar?.href,
            userId: u.account_id || u.uuid,
            emails: compact((emails.values || []).map((e) => e.email))
          }
        },
        repos: async (q) => {
          const query = q?.trim() ? `&q=${encodeURIComponent(`name ~ "${q.trim().replace(/"/g, '')}"`)}` : ''
          const pages = await collectLinked(
            (next) => hostRequest<BitbucketPage>(next, { headers }),
            `${api}/repositories?role=member&pagelen=100&sort=-updated_on${query}`,
            3
          )
          return pages.flatMap((page) =>
            (page.values || []).map((r) => {
              const clone = (r.links?.clone || [])
                .find((c) => c.name === 'https')
                ?.href?.replace(/^https:\/\/[^@/]+@/, 'https://')
              return {
                id: r.uuid,
                fullName: r.full_name,
                name: r.name,
                description: r.description || undefined,
                private: Boolean(r.is_private),
                cloneUrl: clone || `https://bitbucket.org/${r.full_name}.git`,
                webUrl: r.links?.html?.href as VcsRepo['webUrl'],
                updatedAt: r.updated_on
              }
            })
          )
        }
      }
    }
    case 'gitea': {
      const api = `${url}/api/v1`
      const headers = { Authorization: `token ${token}` }
      let login = username || ''
      return {
        headers,
        get basic(): [string, string] {
          return [login || 'oauth2', token]
        },
        whoami: async () => {
          const u = await hostRequest<GiteaUser>(`${api}/user`, { headers })
          login = u.login
          const emails = await hostRequest<Array<{ email: string }>>(`${api}/user/emails`, { headers }).catch(
            () => [] as Array<{ email: string }>
          )
          return {
            login: u.login,
            name: u.full_name || undefined,
            avatarUrl: u.avatar_url,
            userId: String(u.id),
            emails: compact([u.email, ...emails.map((e) => e.email)])
          }
        },
        repos: async (q) => {
          const raw = await collect(
            (page) => hostRequest<GiteaRepoRaw[]>(`${api}/user/repos?limit=50&page=${page}`, { headers }),
            50,
            5
          )
          const all: VcsRepo[] = raw.map((r) => ({
            id: String(r.id),
            fullName: r.full_name,
            name: r.name,
            description: r.description || undefined,
            private: Boolean(r.private),
            cloneUrl: r.clone_url,
            webUrl: r.html_url,
            updatedAt: r.updated_at
          }))
          return filterRepos(all, q)
        },
        contributions: async (account) =>
          mapGiteaHeatmap(
            await hostRequest<Array<{ timestamp: number; contributions: number }>>(
              `${api}/users/${encodeURIComponent(account.login)}/heatmap`,
              { headers }
            )
          )
      }
    }
    case 'azure': {
      const headers = { Authorization: `Basic ${Buffer.from(`:${token}`).toString('base64')}` }
      return {
        headers,
        basic: ['skribly', token],
        whoami: async () => {
          const data = await hostRequest<{
            authenticatedUser?: {
              id?: string
              providerDisplayName?: string
              properties?: { Account?: { $value?: string } }
            }
          }>(`${url}/_apis/connectionData`, { headers })
          const u = data.authenticatedUser || {}
          const email = u.properties?.Account?.$value
          if (!u.id || /anonymous/i.test(u.providerDisplayName || ''))
            throw new Error(
              'Azure DevOps nie rozpoznał tokenu. Sprawdź adres organizacji (https://dev.azure.com/<organizacja>) i token z zakresem Code (Read).'
            )
          return {
            login: email || u.providerDisplayName || '',
            name: u.providerDisplayName,
            userId: u.id,
            emails: email ? [email] : []
          }
        },
        repos: async (q) => {
          const data = await hostRequest<{ value?: AzureRepoRaw[] }>(`${url}/_apis/git/repositories?api-version=7.1`, {
            headers
          })
          const list: VcsRepo[] = (data.value || [])
            .filter((r) => !r.isDisabled)
            .map((r) => ({
              id: r.id,
              fullName: `${r.project?.name}/${r.name}`,
              name: r.name,
              private: r.project?.visibility !== 'public',
              cloneUrl: String(r.remoteUrl || '').replace(/^https:\/\/[^@/]+@/, 'https://'),
              webUrl: r.webUrl
            }))
          return filterRepos(list, q)
        }
      }
    }
  }
}

async function cliToken(tool: 'gh' | 'glab', hostname: string): Promise<string | undefined> {
  const bin = which(tool)
  if (!bin) return undefined
  if (tool === 'gh') {
    const r = await run(bin, ['auth', 'token', '--hostname', hostname], { timeout: 15_000, env: CLI_ENV })
    return r.code === 0 ? r.stdout.trim() || undefined : undefined
  }
  const cfg = await run(bin, ['config', 'get', 'token', '--host', hostname], { timeout: 15_000, env: CLI_ENV })
  if (cfg.code === 0 && cfg.stdout.trim()) return cfg.stdout.trim()
  guard('cli-login')
  const st = await run(bin, ['auth', 'status', '--hostname', hostname, '--show-token'], {
    timeout: 15_000,
    env: CLI_ENV
  })
  return /Token:\s*(\S+)/.exec(`${st.stdout}\n${st.stderr}`)?.[1]
}

const cliCheck = async (tool: 'gh' | 'glab', hostname: string) => {
  const bin = which(tool)
  if (!bin) return { installed: false, authenticated: false }
  guard('cli-login')
  const r = await run(bin, ['auth', 'status', '--hostname', hostname], { timeout: 15_000, env: CLI_ENV })
  const text = `${r.stdout}\n${r.stderr}`
  const user = /account (\S+)/.exec(text)?.[1] || /Logged in to \S+ as (\S+)/.exec(text)?.[1]
  return {
    installed: true,
    authenticated: r.code === 0 && !/not logged|no token/i.test(text),
    user: user?.replace(/[()]/g, '')
  }
}

export async function vcsCliStatus(): Promise<VcsCliStatus> {
  const [gh, glab] = await Promise.all([cliCheck('gh', 'github.com'), cliCheck('glab', 'gitlab.com')])
  return { gh, glab }
}

const VCS_KINDS = new Set(['github', 'gitlab', 'bitbucket', 'gitea', 'azure'])
const SOURCES = new Set(['token', 'gh', 'glab'])

const optionalString = (x: unknown): boolean => x === undefined || typeof x === 'string'

function checkedAccountInput(input: unknown): VcsAccountInput {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error('Niepoprawne dane konta.')
  const v = input as Record<string, unknown>
  if (
    typeof v.kind !== 'string' ||
    !VCS_KINDS.has(v.kind) ||
    !optionalString(v.url) ||
    !optionalString(v.token) ||
    !optionalString(v.username) ||
    (v.source !== undefined && (typeof v.source !== 'string' || !SOURCES.has(v.source)))
  )
    throw new Error('Niepoprawne dane konta.')
  return input as VcsAccountInput
}

export async function vcsConnect(raw: VcsAccountInput): Promise<VcsAccount> {
  const input = checkedAccountInput(raw)
  const url = normalizeInstanceUrl(input.kind, input.url)
  if (!/^https?:\/\/[^/]+/.test(url))
    throw new Error(
      input.kind === 'azure'
        ? 'Podaj adres organizacji, np. https://dev.azure.com/firma.'
        : 'Podaj adres serwera, np. https://git.firma.pl.'
    )
  const source = input.source || 'token'
  let token = input.token?.trim()
  if (source !== 'token') {
    token = await cliToken(source, host(url))
    if (!token)
      throw new Error(
        source === 'gh'
          ? 'GitHub CLI nie jest zalogowany. Kliknij „Zaloguj przez przeglądarkę”.'
          : 'GitLab CLI nie jest zalogowany. Kliknij „Zaloguj przez glab”.'
      )
  }
  if (!token) throw new Error('Wklej token.')
  if (input.kind === 'bitbucket' && !input.username?.trim())
    throw new Error('Bitbucket: podaj nazwę użytkownika (Personal settings → Account settings → Username).')
  const p = platform(input.kind, url, token, input.username?.trim())
  const who = await p.whoami()
  const all = stored()
  const existing = all.find(
    (a) => a.kind === input.kind && a.url === url && a.login.toLowerCase() === who.login.toLowerCase()
  )
  const id = existing?.id || randomUUID()
  const account: Stored = {
    id,
    kind: input.kind,
    url,
    login: who.login,
    name: who.name,
    avatarUrl: who.avatarUrl,
    userId: who.userId,
    emails: [...new Set(who.emails.map(normalizeEmail))],
    source,
    username: input.username?.trim() || undefined,
    trackerId: existing?.trackerId,
    addedAt: existing?.addedAt || new Date().toISOString()
  }
  await setSecret(secretKey(id), token)
  if (input.alsoTracker && (input.kind === 'github' || input.kind === 'gitlab')) {
    const tracker = await saveTracker({
      id: account.trackerId,
      kind: input.kind,
      name: `${VCS_LABELS[input.kind]} (${who.login})`,
      url: input.kind === 'github' ? githubApi(url) : url,
      secret: token
    })
    account.trackerId = tracker.id
  }
  writeJson('vcs-accounts', [...all.filter((a) => a.id !== id), account])
  return { ...account, hasSecret: hasSecret(secretKey(id)) }
}

export async function vcsRemove(id: string): Promise<void> {
  const account = stored().find((a) => a.id === id)
  await setSecret(secretKey(id), undefined)
  writeJson(
    'vcs-accounts',
    stored().filter((a) => a.id !== id)
  )
  if (account) repoCache.delete(id)
}

async function credentials(id: string): Promise<{ account: VcsAccount; token: string; api: Platform }> {
  const account = listVcsAccounts().find((a) => a.id === id)
  if (!account) throw new Error('Nie ma takiego konta Git.')
  const token = await getSecret(secretKey(id))
  if (!token)
    throw new Error(
      `Brak tokenu dla ${VCS_LABELS[account.kind]} (${account.login}). Połącz konto ponownie w Ustawieniach → Konta Git.`
    )
  return { account, token, api: platform(account.kind, account.url, token, account.username) }
}

const repoCache = new Map<string, { at: number; list: VcsRepo[] }>()

export async function vcsRepos(accountId: string, query?: string): Promise<VcsRepo[]> {
  const { account, api } = await credentials(accountId)
  if (query?.trim() && (account.kind === 'gitlab' || account.kind === 'bitbucket')) return api.repos(query)
  const cached = repoCache.get(accountId)
  const list = cached && Date.now() - cached.at < 5 * 60_000 ? cached.list : await api.repos()
  repoCache.set(accountId, { at: Date.now(), list })
  const q = query?.trim().toLowerCase()
  return q ? list.filter((r) => `${r.fullName} ${r.description || ''}`.toLowerCase().includes(q)) : list
}

export async function vcsContributions(accountId: string, since: Date): Promise<Map<string, number> | undefined> {
  const { account, api } = await credentials(accountId)
  return api.contributions ? api.contributions(account, since) : undefined
}

export const supportsContributions = (kind: VcsKind): boolean =>
  kind === 'github' || kind === 'gitlab' || kind === 'gitea'

export function transientAuthEnv(cloneUrl: string, user: string, token: string): Record<string, string> {
  const origin = new URL(cloneUrl).origin
  return {
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `http.${origin}/.extraHeader`,
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`${user}:${token}`).toString('base64')}`
  }
}

let activeClone: { child: ChildProcess; cancelled: boolean } | undefined

function spawnWithProgress(
  file: string,
  args: string[],
  env: Record<string, string>,
  repo: string,
  cwd: string
): Promise<{ code: number; tail: string }> {
  guard('git-clone')
  return new Promise((resolve) => {
    const child = startChild(() => spawn(file, args, { cwd, env: { ...process.env, ...env }, windowsHide: true }))
    activeClone = { child, cancelled: false }
    let tail = ''
    let last = 0
    const onData = (chunk: Buffer) => {
      const text = chunk.toString()
      tail = (tail + text).slice(-2000)
      const line = text
        .split(/[\r\n]+/)
        .map((l) => l.trim())
        .findLast(Boolean)
      if (line && Date.now() - last > 150) {
        last = Date.now()
        emit('vcs:clone', { repo, line })
      }
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('error', (e) => resolve({ code: -1, tail: e.message }))
    child.on('close', (code) => resolve({ code: code ?? -1, tail }))
  })
}

export async function vcsClone(opts: { accountId: string; repo: VcsRepo; parentDir: string }): Promise<Project> {
  const { account, token, api } = await credentials(opts.accountId)
  const parent = path.resolve(opts.parentDir)
  if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) throw new Error('Wybrany folder nie istnieje.')
  const name = opts.repo.name.replace(/[^\w.-]+/g, '-') || 'repo'
  const target = path.join(parent, name)
  if (fs.existsSync(target) && fs.readdirSync(target).length)
    throw new Error(`Folder ${target} już istnieje i nie jest pusty. Wybierz inny folder albo dodaj go jako projekt.`)
  guard('git-clone')
  const gh = which('gh')
  let result: { code: number; tail: string }
  if (
    account.kind === 'github' &&
    gh &&
    host(account.url) === 'github.com' &&
    (await run(gh, ['auth', 'status'], { timeout: 15_000, env: CLI_ENV })).code === 0
  ) {
    result = await spawnWithProgress(
      gh,
      ['repo', 'clone', opts.repo.fullName, target, '--', '--progress'],
      CLI_ENV,
      opts.repo.fullName,
      parent
    )
  } else {
    if (!opts.repo.cloneUrl.startsWith('https://'))
      throw new Error('To repozytorium nie ma adresu HTTPS do klonowania.')
    const [user, pass] = api.basic
    result = await spawnWithProgress(
      'git',
      ['clone', '--progress', opts.repo.cloneUrl, target],
      transientAuthEnv(opts.repo.cloneUrl, user, pass || token),
      opts.repo.fullName,
      parent
    )
  }
  if (result.code !== 0) {
    const reason = result.tail
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !/^(remote: )?(Counting|Compressing|Receiving|Resolving|Enumerating)/.test(l))
      .slice(-3)
      .join(' ')
    throw new Error(`Klonowanie nie powiodło się: ${reason || `kod ${result.code}`}`)
  }
  emit('vcs:clone', { repo: opts.repo.fullName, line: 'Gotowe.' })
  return addProject(target)
}

export function vcsCloneCancel(): void {
  if (!activeClone) return
  activeClone.cancelled = true
  activeClone.child.kill()
}

const repoKey = (url: string) =>
  url
    .trim()
    .replace(/^git@([^:]+):/, 'https://$1/')
    .replace(/^ssh:\/\/git@/, 'https://')
    .replace(/\.git$/, '')
    .toLowerCase()

const sameRepo = (a: string, b: string): boolean => repoKey(a) === repoKey(b)

export async function vcsCloneUrl(opts: { url: string; parentDir: string; branch?: string }): Promise<Project> {
  const link = parseRepoLink(opts.url)
  const parent = path.resolve(opts.parentDir)
  if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) throw new Error('Wybrany folder nie istnieje.')
  const target = path.join(parent, link.name)
  if (fs.existsSync(target) && fs.readdirSync(target).length) {
    const origin = await run('git', ['-C', target, 'remote', 'get-url', 'origin'], { timeout: 10_000 })
    if (origin.code === 0 && sameRepo(origin.stdout, link.url)) {
      emit('vcs:clone', { repo: opts.url, line: 'To repozytorium już jest w tym folderze.' })
      return addProject(target)
    }
    throw new Error(`Folder ${target} już istnieje i nie jest pusty. Wybierz inny folder.`)
  }
  guard('git-clone')
  const branch = opts.branch?.trim() || link.branch
  if (branch && (branch.startsWith('-') || /\s/.test(branch))) throw new Error('Nieprawidłowa nazwa gałęzi.')
  const branchArgs = branch ? ['--branch', branch] : []
  const quiet = { ...CLI_ENV, GIT_TERMINAL_PROMPT: '0' }
  const account = link.url.startsWith('https:')
    ? listVcsAccounts().find((a) => a.hasSecret && host(a.url) === link.host)
    : undefined
  const gh = which('gh')
  let result: { code: number; tail: string }
  if (account) {
    const { token, api } = await credentials(account.id)
    const [user, pass] = api.basic
    result = await spawnWithProgress(
      'git',
      ['clone', '--progress', ...branchArgs, '--', link.url, target],
      { ...quiet, ...transientAuthEnv(link.url, user, pass || token) },
      opts.url,
      parent
    )
  } else if (
    link.host === 'github.com' &&
    gh &&
    (await run(gh, ['auth', 'status'], { timeout: 15_000, env: CLI_ENV })).code === 0
  ) {
    result = await spawnWithProgress(
      gh,
      ['repo', 'clone', link.fullName, target, '--', '--progress', ...branchArgs],
      quiet,
      opts.url,
      parent
    )
  } else {
    result = await spawnWithProgress(
      'git',
      ['clone', '--progress', ...branchArgs, '--', link.url, target],
      quiet,
      opts.url,
      parent
    )
  }
  const cancelled = activeClone?.cancelled
  activeClone = undefined
  if (cancelled) {
    removeTree(target)
    throw new Error('Przerwano klonowanie.')
  }
  if (result.code !== 0) {
    const denied =
      /authentication|could not read username|permission denied|not found|repository .* not found|could not resolve/i.test(
        result.tail
      )
    const reason = result.tail
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(-2)
      .join(' ')
    throw new Error(
      denied
        ? `Nie ma dostępu do repozytorium albo adres jest błędny. Prywatne repozytorium połącz w Ustawieniach → Konta Git. (${reason})`
        : `Klonowanie nie powiodło się: ${reason || `kod ${result.code}`}`
    )
  }
  emit('vcs:clone', { repo: opts.url, line: 'Gotowe.' })
  return addProject(target)
}

export const vcsLabel = (a: Pick<VcsAccount, 'kind' | 'login' | 'url'>): string => {
  const base = VCS_LABELS[a.kind]
  const h = (() => {
    try {
      return host(a.url)
    } catch {
      return ''
    }
  })()
  const custom = h && !['github.com', 'gitlab.com', 'bitbucket.org'].includes(h) ? ` · ${h}` : ''
  return `${base} (${a.login})${custom}`
}
