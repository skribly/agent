/*
 * Collects and aggregates local Git activity for the dashboard and activity views.
 * It reads commit history, merges configured sources, and computes daily, yearly, and streak statistics.
 * Sources: local commits of the Skribly projects and of repositories found in the chosen folders (all branches, every identity
 * of the person, no duplicates) plus contribution calendars of the connected Git accounts. The result is kept in memory
 * and on disk; refreshing runs in the background and ends with an `activity:update` event. Without a saved configuration
 * the usual code folders are scanned so activity works from the first launch. A stale result is returned at once and
 * refreshed in the background; a day change or an added or removed project forces a recount.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type {
  ActivityConfig,
  ActivityConfigState,
  ActivityData,
  ActivityRepo,
  ActivitySource,
  DashboardData
} from '@shared/types'
import {
  commitDay,
  countByDay,
  dayKey,
  dayRange,
  dedupeCommits,
  LOG_FORMAT,
  makeIdentities,
  mergeActivity,
  normalizeEmail,
  parseGitLog,
  streaks,
  sumLast,
  sumYear,
  type LocalCommit
} from '@shared/vcs'
import { emit } from '../bus'
import { run } from '../env'
import { readJson, writeJson } from '../store'
import { listProjects } from './projects'
import { listVcsAccounts, supportsContributions, vcsContributions, vcsLabel } from './vcs'

const DAYS = 371
const FRESH_MS = 10 * 60_000
const SCAN_MS = 6 * 60 * 60_000
const DEPTH = 3
const SKIP = new Set([
  'node_modules',
  'Library',
  'Applications',
  'vendor',
  'dist',
  'build',
  'out',
  'target',
  '.cache',
  'Pods',
  'DerivedData',
  'venv',
  '.venv',
  '__pycache__'
])
const SUGGEST = ['Developer', 'Projects', 'projects', 'code', 'Code', 'src', 'repos', 'git', 'workspace', 'dev']

const CONFIG_FILE = 'activity-config'

export function suggestedFolders(home = os.homedir()): string[] {
  const seen = new Set<string>()
  return SUGGEST.map((d) => path.join(home, d)).filter((dir) => {
    try {
      const real = fs.realpathSync(dir).toLowerCase()
      if (seen.has(real) || !fs.statSync(dir).isDirectory()) return false
      seen.add(real)
      return true
    } catch {
      return false
    }
  })
}

export function activityConfig(): ActivityConfig {
  const saved = readJson<Partial<ActivityConfig> | null>(CONFIG_FILE, null)
  if (!saved || !Array.isArray(saved.folders)) return { folders: suggestedFolders(), extraEmails: [], discover: true }
  return { folders: saved.folders || [], extraEmails: saved.extraEmails || [], discover: saved.discover ?? true }
}

async function globalEmails(): Promise<string[]> {
  const r = await run('git', ['config', '--global', '--get-all', 'user.email'], { timeout: 10_000 })
  return r.code === 0
    ? r.stdout
        .split('\n')
        .map((e) => e.trim())
        .filter(Boolean)
    : []
}

function accountEmails(): string[] {
  return [...new Set(listVcsAccounts().flatMap((a) => a.emails))]
}

export async function activityConfigState(): Promise<ActivityConfigState> {
  return {
    config: activityConfig(),
    suggested: suggestedFolders(),
    gitEmails: await globalEmails(),
    accountEmails: accountEmails(),
    discovered: readScan()?.repos.length || 0
  }
}

export async function activityConfigSet(patch: Partial<ActivityConfig>): Promise<ActivityConfigState> {
  const next = { ...activityConfig(), ...patch }
  next.folders = [...new Set(next.folders.map((f) => path.resolve(f.replace(/^~(?=$|[\\/])/, os.homedir()))))]
  next.extraEmails = [...new Set(next.extraEmails.map(normalizeEmail).filter((e) => e.includes('@')))]
  writeJson(CONFIG_FILE, next)
  if ('folders' in patch) writeJson('activity-scan', null)
  cache = undefined
  void refresh()
  return activityConfigState()
}

export async function discoverRepos(roots: string[], depth = DEPTH): Promise<string[]> {
  const found: string[] = []
  const walk = async (dir: string, level: number): Promise<void> => {
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    if (entries.some((e) => e.name === '.git')) {
      found.push(dir)
      return
    }
    if (level >= depth) return
    await Promise.all(
      entries
        .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name))
        .map((e) => walk(path.join(dir, e.name), level + 1))
    )
  }
  await Promise.all(roots.map((r) => walk(r, 0)))
  return [...new Set(found)]
}

interface Scan {
  at: number
  folders: string[]
  repos: string[]
}

const readScan = (): Scan | null => {
  const s = readJson<Scan | null>('activity-scan', null)
  return s && Array.isArray(s.repos) && Array.isArray(s.folders) ? s : null
}

async function reposToScan(
  config: ActivityConfig,
  force: boolean
): Promise<Array<{ path: string; name: string; projectId?: string }>> {
  const projects = listProjects().map((p) => ({ path: p.path, name: p.name, projectId: p.id }))
  if (!config.discover || !config.folders.length) return projects
  let scan = readScan()
  const sameFolders = scan && scan.folders.join('\n') === config.folders.join('\n')
  if (force || !scan || !sameFolders || Date.now() - scan.at > SCAN_MS) {
    scan = { at: Date.now(), folders: config.folders, repos: await discoverRepos(config.folders) }
    writeJson('activity-scan', scan)
  }
  const known = new Set(projects.map((p) => path.resolve(p.path)))
  return [
    ...projects,
    ...scan.repos.filter((r) => !known.has(path.resolve(r))).map((r) => ({ path: r, name: path.basename(r) }))
  ]
}

async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = Array.from<R>({ length: items.length })
  let next = 0
  const work = async (): Promise<void> => {
    if (next >= items.length) return
    const i = next++
    out[i] = await fn(items[i])
    await work()
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, work))
  return out
}

let cache: ActivityData | undefined
let running: Promise<ActivityData> | undefined

let projectsKey = ''
const currentProjectsKey = () =>
  listProjects()
    .map((p) => p.path)
    .toSorted()
    .join('\n')

async function compute(force: boolean): Promise<ActivityData> {
  projectsKey = currentProjectsKey()
  const config = activityConfig()
  const accounts = listVcsAccounts().filter((a) => a.hasSecret)
  const repos = await reposToScan(config, force)
  const repoEmails = await pool(repos, 8, async (r) =>
    (await run('git', ['config', '--get-all', 'user.email'], { cwd: r.path, timeout: 10_000 })).stdout.split('\n')
  )
  const ids = makeIdentities(
    [...(await globalEmails()), ...repoEmails.flat(), ...accounts.flatMap((a) => a.emails), ...config.extraEmails],
    accounts.filter((a) => a.kind === 'github').map((a) => a.login)
  )
  const days = dayRange(new Date(), DAYS)
  const since = days[0]
  const perRepo = await pool(repos, 6, async (r) => {
    const res = await run(
      'git',
      ['-c', 'core.quotepath=off', 'log', '--all', `--since=${since}T00:00:00`, `--format=${LOG_FORMAT}`],
      { cwd: r.path, timeout: 60_000 }
    )
    return res.code === 0 ? parseGitLog(res.stdout, r.path, ids) : []
  })
  const commits = dedupeCommits(perRepo.flat().toSorted((a, b) => b.date.localeCompare(a.date)))
  const sinceDay = since
  const mine = commits.filter((c) => commitDay(c.date) >= sinceDay)
  const local = countByDay(mine.map((c) => commitDay(c.date)))

  const sources: ActivitySource[] = [{ id: 'local', label: 'Lokalne repozytoria', kind: 'local', total: mine.length }]
  const remotes: Array<{ id: string; days: Map<string, number> }> = []
  await Promise.all(
    accounts
      .filter((a) => supportsContributions(a.kind))
      .map(async (a) => {
        const source: ActivitySource = { id: a.id, label: vcsLabel(a), kind: a.kind, total: 0 }
        sources.push(source)
        try {
          const map = await vcsContributions(a.id, new Date(`${since}T00:00:00`))
          if (!map) return
          remotes.push({ id: a.id, days: map })
          source.total = days.reduce((s, d) => s + (map.get(d) || 0), 0)
        } catch (error) {
          source.error = (error as Error).message
        }
      })
  )
  const merged = mergeActivity(days, local, remotes)
  const st = streaks(merged)

  const byPath = new Map(repos.map((r) => [r.path, r]))
  const d14 = days.at(-14) ?? days[0]
  const m3 = days.at(-91) ?? days[0]
  const top = new Map<string, ActivityRepo>()
  for (const c of mine) {
    const r = byPath.get(c.repo)
    const entry = top.get(c.repo) || {
      name: r?.name || path.basename(c.repo),
      path: c.repo,
      projectId: r?.projectId,
      d14: 0,
      m3: 0,
      y1: 0
    }
    const day = commitDay(c.date)
    entry.y1++
    if (day >= m3) entry.m3++
    if (day >= d14) entry.d14++
    top.set(c.repo, entry)
  }

  return {
    days: merged,
    sources: sources.toSorted((a, b) =>
      a.kind === 'local' ? -1 : b.kind === 'local' ? 1 : a.label.localeCompare(b.label)
    ),
    totalYear: sumYear(merged),
    week: sumLast(merged, 7),
    streak: st.current,
    longestStreak: st.longest,
    topRepos: [...top.values()].toSorted((a, b) => b.y1 - a.y1).slice(0, 30),
    recent: mine.slice(0, 15).map((c) => recentOf(c, byPath.get(c.repo))),
    identities: [...ids.emails].toSorted(),
    repos: repos.length,
    updatedAt: new Date().toISOString(),
    refreshing: false
  }
}

const recentOf = (c: LocalCommit, r?: { name: string; projectId?: string }): DashboardData['recent'][number] => ({
  projectId: r?.projectId || '',
  project: r?.name || path.basename(c.repo),
  subject: c.subject,
  date: c.date,
  hash: c.hash.slice(0, 7),
  path: c.repo
})

function refresh(force = false): Promise<ActivityData> {
  running ??= compute(force)
    .then((data) => {
      cache = data
      writeJson('activity-cache', data)
      emit('activity:update', data)
      return data
    })
    .finally(() => {
      running = undefined
    })
  return running
}

export async function getActivity(force = false): Promise<ActivityData> {
  if (force) return refresh(true)
  if (!cache) {
    const saved = readJson<ActivityData | null>('activity-cache', null)
    cache = saved && Array.isArray(saved.days) ? saved : undefined
  }
  if (cache && cache.days.at(-1)?.date !== dayKey(new Date())) cache = undefined
  if (!cache) return refresh()
  if (projectsKey && projectsKey !== currentProjectsKey()) return refresh()
  if (Date.now() - new Date(cache.updatedAt).getTime() > FRESH_MS) {
    void refresh().catch(() => undefined)
    return { ...cache, refreshing: true }
  }
  return { ...cache, refreshing: Boolean(running) }
}

export function invalidateActivity(): void {
  if (cache) cache = { ...cache, updatedAt: new Date(0).toISOString() }
}
