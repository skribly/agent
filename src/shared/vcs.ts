/*
 * Git accounts (GitHub, GitLab, Bitbucket, Gitea or Forgejo, Azure DevOps) and activity in repositories.
 * Pure functions without Node or Electron: the main process, the interface and the tests use them.
 *
 * Instance addresses are the website, not the API; Gitea and Azure DevOps have no default. A form field is normalized: empty
 * becomes the default, no protocol becomes https, and api.github.com typed out of habit becomes github.com. The token
 * page opens with the permissions filled in where the platform allows it (GitHub classic PAT: repo, read:user,
 * user:email; GitLab: read_api, read_user, read_repository).
 * Identities: GitHub logins match noreply addresses `<id>+<login>@users.noreply.github.com`; a commit author (e-mail)
 * is matched against the identities of the user. Commits come from `git log --format=LOG_FORMAT` and only the commits of
 * the user stay; the same commit in two clones or worktrees counts once (the first occurrence wins).
 * Days: the date is local YYYY-MM-DD (not UTC: a commit at 0:30 belongs to the day it was made), taken from the ISO date
 * with offset (%aI), so in the author's zone as git shows it. Sources are merged into one calendar: local commits are
 * usually also on the platform (after a push), so they are not summed: the value of a day is max(local, sum of the
 * platforms), and the platforms differ among themselves, so they are added. The current streak counts from today, or from
 * yesterday when today is still empty, next to the longest streak. The heatmap grid has week columns of 7 days from
 * Monday (Monday = 0) and null for a day outside the range; the color level 0-4 is relative to the maximum (quartiles as
 * GitHub does).
 * Platform responses: GitHub GraphQL contributionsCollection.contributionCalendar, GitLab /users/:id/events (each event
 * is 1, as in the GitLab calendar), gitlab.com users/<login>/calendar.json ({ "2026-01-02": 3 }) and Gitea or Forgejo
 * /users/<login>/heatmap ([{ timestamp, contributions }], UTC seconds). A repository name for labels comes from the
 * address (`https://host/group/repo.git` becomes `group/repo`). The parser of what a person pastes reads a browser
 * link, a clone address or owner/repo for GitHub. Only https and ssh pass, because git also understands transports that
 * run commands, and a link with a password is refused so that it never lands in .git/config.
 */

import type { ActivityDay, VcsKind } from './types'

export const VCS_LABELS: Record<VcsKind, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
  gitea: 'Gitea / Forgejo',
  azure: 'Azure DevOps'
}

export const VCS_DEFAULT_URL: Record<VcsKind, string> = {
  github: 'https://github.com',
  gitlab: 'https://gitlab.com',
  bitbucket: 'https://bitbucket.org',
  gitea: '',
  azure: ''
}

export const trimSlash = (url: string): string => url.trim().replace(/\/+$/, '')

export function normalizeInstanceUrl(kind: VcsKind, url?: string): string {
  const raw = trimSlash(url || '') || VCS_DEFAULT_URL[kind]
  if (!raw) return ''
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  return withProto.replace(/^https:\/\/api\.github\.com$/i, 'https://github.com')
}

export function tokenPageUrl(kind: VcsKind, url?: string): string | undefined {
  const base = normalizeInstanceUrl(kind, url)
  switch (kind) {
    case 'github':
      return `${base}/settings/tokens/new?scopes=repo,read:user,user:email&description=Skribly`
    case 'gitlab':
      return `${base}/-/user_settings/personal_access_tokens?name=Skribly&scopes=read_api,read_user,read_repository`
    case 'bitbucket':
      return 'https://bitbucket.org/account/settings/app-passwords/new'
    case 'gitea':
      return base ? `${base}/user/settings/applications` : undefined
    case 'azure':
      return base ? `${base}/_usersSettings/tokens` : undefined
  }
}

export interface Identities {
  emails: Set<string>
  logins: Set<string>
}

export const normalizeEmail = (email: string): string => email.trim().toLowerCase()

export const githubNoreply = (id: string | number, login: string): string[] => [
  `${id}+${login}@users.noreply.github.com`.toLowerCase(),
  `${login}@users.noreply.github.com`.toLowerCase()
]

export function makeIdentities(
  emails: Array<string | undefined | null>,
  logins: Array<string | undefined | null> = []
): Identities {
  return {
    emails: new Set(emails.filter((e): e is string => Boolean(e && e.includes('@'))).map(normalizeEmail)),
    logins: new Set(logins.filter((l): l is string => Boolean(l)).map((l) => l.toLowerCase()))
  }
}

const NOREPLY = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/i

export function matchesIdentity(email: string, ids: Identities): boolean {
  const e = normalizeEmail(email)
  if (!e) return false
  if (ids.emails.has(e)) return true
  const noreply = NOREPLY.exec(e)
  return Boolean(noreply && ids.logins.has(noreply[1].toLowerCase()))
}

export const LOG_FORMAT = '%H%x1f%aI%x1f%ae%x1f%s'

export interface LocalCommit {
  hash: string
  date: string
  email: string
  subject: string
  repo: string
}

export function parseGitLog(out: string, repo: string, ids: Identities): LocalCommit[] {
  const commits: LocalCommit[] = []
  for (const line of out.split('\n')) {
    if (!line) continue
    const [hash, date, email, ...rest] = line.split('\x1f')
    if (!hash || !date || !matchesIdentity(email || '', ids)) continue
    commits.push({ hash, date, email, subject: rest.join('\x1f'), repo })
  }
  return commits
}

export function dedupeCommits<T extends { hash: string }>(commits: T[]): T[] {
  const seen = new Set<string>()
  return commits.filter((c) => (seen.has(c.hash) ? false : (seen.add(c.hash), true)))
}

const p = (n: number) => String(n).padStart(2, '0')

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export const commitDay = (iso: string): string => iso.slice(0, 10)

export function dayRange(end: Date, count: number): string[] {
  const out: string[] = []
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i)
    out.push(dayKey(d))
  }
  return out
}

export const countByDay = (dates: string[]): Map<string, number> => {
  const m = new Map<string, number>()
  for (const d of dates) m.set(d, (m.get(d) || 0) + 1)
  return m
}

export function mergeActivity(
  days: string[],
  local: Map<string, number>,
  remotes: Array<{ id: string; days: Map<string, number> }>
): ActivityDay[] {
  return days.map((date) => {
    const counts: Record<string, number> = {}
    const l = local.get(date) || 0
    if (l) counts.local = l
    let remote = 0
    for (const r of remotes) {
      const n = r.days.get(date) || 0
      if (n) {
        counts[r.id] = n
        remote += n
      }
    }
    return { date, total: Math.max(l, remote), counts }
  })
}

export function streaks(days: Array<{ date: string; total: number }>): { current: number; longest: number } {
  let longest = 0
  let run = 0
  for (const d of days) {
    run = d.total > 0 ? run + 1 : 0
    longest = Math.max(longest, run)
  }
  let current = 0
  let i = days.length - 1
  if (i >= 0 && days[i].total === 0) i--
  for (; i >= 0 && days[i].total > 0; i--) current++
  return { current, longest }
}

export const sumLast = (days: Array<{ total: number }>, n: number): number =>
  days.slice(-n).reduce((s, d) => s + d.total, 0)

export function sumYear(days: Array<{ date: string; total: number }>): number {
  const year = days.at(-1)?.date.slice(0, 4)
  return days.filter((d) => d.date.startsWith(year || '')).reduce((s, d) => s + d.total, 0)
}

export function heatmapWeeks<T extends { date: string }>(days: T[]): Array<Array<T | null>> {
  if (!days.length) return []
  const first = new Date(`${days[0].date}T12:00:00`)
  const offset = (first.getDay() + 6) % 7
  const cells: Array<T | null> = [...Array(offset).fill(null), ...days]
  while (cells.length % 7) cells.push(null)
  const weeks: Array<Array<T | null>> = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

export function heatLevel(n: number, max: number): number {
  if (n <= 0 || max <= 0) return 0
  const r = n / max
  return r > 0.75 ? 4 : r > 0.5 ? 3 : r > 0.25 ? 2 : 1
}

interface GithubCalendarJson {
  data?: { viewer?: GithubRoot | null; user?: GithubRoot | null } | null
  errors?: Array<{ message?: string }>
}
interface GithubRoot {
  contributionsCollection?: {
    contributionCalendar?: {
      weeks?: Array<{ contributionDays?: Array<{ date?: unknown; contributionCount: number }> } | null>
    }
  }
}

export function mapGithubCalendar(json: GithubCalendarJson): Map<string, number> {
  const root = json?.data?.viewer ?? json?.data?.user
  const weeks = root?.contributionsCollection?.contributionCalendar?.weeks
  if (!Array.isArray(weeks)) {
    const message = json?.errors?.[0]?.message
    throw new Error(message ? `GitHub GraphQL: ${message}` : 'GitHub nie zwrócił kalendarza wkładów.')
  }
  const out = new Map<string, number>()
  for (const w of weeks)
    for (const d of w?.contributionDays || [])
      if (d?.date && d.contributionCount > 0) out.set(String(d.date), Number(d.contributionCount))
  return out
}

export function mapGitlabEvents(events: Array<{ created_at?: unknown } | null | undefined>): Map<string, number> {
  return countByDay(events.flatMap((e) => (e?.created_at ? [commitDay(String(e.created_at))] : [])))
}

export function mapGitlabCalendar(json: Record<string, number>): Map<string, number> {
  return new Map(
    Object.entries(json || {})
      .filter(([, n]) => Number(n) > 0)
      .map(([d, n]) => [d, Number(n)])
  )
}

export function mapGiteaHeatmap(list: Array<{ timestamp: number; contributions: number }>): Map<string, number> {
  const out = new Map<string, number>()
  for (const x of list || []) {
    const day = dayKey(new Date(Number(x.timestamp) * 1000))
    out.set(day, (out.get(day) || 0) + Number(x.contributions || 0))
  }
  return out
}

export function repoLabel(url: string): string {
  return url.replace(/\.git$/, '').replace(/^.*?[:/]{1,3}[^/:]+[:/]/, '')
}

export interface RepoLink {
  url: string
  name: string
  host: string
  fullName: string
  branch?: string
}

const SAFE_PATH = /^[\w.~-]+(\/[\w.~-]+)+$/

export function parseRepoLink(input: string): RepoLink {
  const raw = input.trim().replace(/\s+$/, '')
  const invalid = new Error('To nie wygląda na adres repozytorium. Wklej link https, adres git@ albo właściciel/nazwa.')
  if (!raw || raw.startsWith('-') || /\s/.test(raw)) throw invalid
  const finish = (url: string, host: string, repoPath: string, branch?: string): RepoLink => {
    const clean = repoPath.replace(/\.git$/, '')
    if (!SAFE_PATH.test(clean) || clean.split('/').some((part) => part === '..' || part === '.')) throw invalid
    return {
      url,
      host: host.toLowerCase(),
      fullName: clean,
      name: clean.split('/').pop() ?? clean,
      ...(branch ? { branch } : {})
    }
  }
  const scp = /^([\w.-]+)@([\w.-]+):(.+)$/.exec(raw)
  if (scp) return finish(raw, scp[2], scp[3])
  if (/^[\w.-]+\/[\w.-]+$/.test(raw) && !raw.includes('..'))
    return finish(`https://github.com/${raw.replace(/\.git$/, '')}.git`, 'github.com', raw)
  let parsed: URL
  try {
    parsed = new URL(/^[\w.-]+\.[a-z]{2,}\//i.test(raw) ? `https://${raw}` : raw)
  } catch {
    throw invalid
  }
  if (parsed.protocol === 'ssh:') {
    if (parsed.password)
      throw new Error('Usuń hasło z adresu. Prywatne repozytoria łączysz przez konto w Ustawieniach → Konta Git.')
    return finish(raw, parsed.hostname, parsed.pathname.replace(/^\/+/, ''))
  }
  if (parsed.protocol !== 'https:') throw invalid
  if (parsed.username || parsed.password)
    throw new Error('Usuń login i hasło z adresu. Prywatne repozytoria łączysz przez konto w Ustawieniach → Konta Git.')
  const parts = parsed.pathname
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean)
  const host = parsed.hostname.toLowerCase()
  const dash = parts.indexOf('-')
  const twoLevel = host === 'github.com' || host === 'bitbucket.org'
  const repoParts = dash > 0 ? parts.slice(0, dash) : twoLevel ? parts.slice(0, 2) : parts
  const rest = dash > 0 ? parts.slice(dash + 1) : twoLevel ? parts.slice(2) : []
  const branch = (rest[0] === 'tree' || rest[0] === 'src') && rest[1] ? rest.slice(1).join('/') : undefined
  const repoPath = repoParts.join('/')
  return finish(`https://${parsed.host}/${repoPath.replace(/\.git$/, '')}.git`, host, repoPath, branch)
}
