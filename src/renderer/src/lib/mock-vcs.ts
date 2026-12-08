/*
 * Supplies deterministic demo data and behavior for Git service accounts and activity.
 * It is used by the browser demo to mock provider login, repositories, cloning, and metrics.
 *
 * Git accounts and activity in demo mode: a GitHub account from gh, a deterministic heatmap for a year, a
 * list of repositories and a fake clone with progress. It is attached to mockApi in ./mock. A seed gives
 * repeatable random numbers, so screenshots always look the same.
 */

import type { ActivityConfig, ActivityConfigState, ActivityData, Api, VcsAccount, VcsRepo } from '@shared/types'
import {
  dayRange,
  githubNoreply,
  mergeActivity,
  normalizeInstanceUrl,
  streaks,
  sumLast,
  sumYear,
  VCS_LABELS
} from '@shared/vcs'
import { emitLocal } from './api'

type VcsApi = Pick<
  Api,
  | 'vcsAccounts'
  | 'vcsCliStatus'
  | 'vcsConnect'
  | 'vcsRemove'
  | 'vcsRepos'
  | 'vcsClone'
  | 'activity'
  | 'activityConfig'
  | 'activityConfigSet'
  | 'pickFolder'
>

const HOME = '~'
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

let accounts: VcsAccount[] = [
  {
    id: 'vcs-gh',
    kind: 'github',
    url: 'https://github.com',
    login: 'annanowak',
    name: 'Anna Nowak',
    userId: '5821934',
    emails: ['anna.nowak@example.com', ...githubNoreply(5821934, 'annanowak')],
    source: 'gh',
    addedAt: new Date(Date.now() - 40 * 86_400_000).toISOString(),
    hasSecret: true
  }
]

let config: ActivityConfig = {
  folders: [`${HOME}/Developer`, `${HOME}/Projekty`],
  extraEmails: ['anna.nowak@example.org'],
  discover: true
}

function rand(seed: number): () => number {
  let s = seed
  return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648
}

function demoDays(seed: number, scale: number): Map<string, number> {
  const r = rand(seed)
  const days = dayRange(new Date(), 371)
  const out = new Map<string, number>()
  days.forEach((d, i) => {
    const dow = new Date(`${d}T12:00:00`).getDay()
    const weekend = dow === 0 || dow === 6
    const season = 0.55 + 0.45 * Math.sin(i / 38)
    const p = (weekend ? 0.25 : 0.82) * season
    if (r() < p) out.set(d, Math.max(1, Math.round(r() * 9 * season * scale)))
  })
  return out
}

const REPOS: VcsRepo[] = [
  ['transit-board', 'Tablica odjazdów — React i Vite', false],
  ['api-odjazdow', 'API odjazdów (NestJS)', true],
  ['design-system', 'Wspólne komponenty React i tokeny', false],
  ['infra', 'Terraform i GitHub Actions', true],
  ['dotfiles', 'Konfiguracja zsh, git i edytora', false],
  ['aplikacja-mobilna', 'React Native — tablica odjazdów na telefon', true],
  ['blog', 'Blog o projektach w Astro', false],
  ['import-gtfs', 'Import rozkładów GTFS do bazy', true]
].map(([name, description, priv], i) => ({
  id: String(1000 + i),
  fullName: `${i % 3 === 0 ? 'annanowak' : 'demo-org'}/${name}`,
  name: String(name),
  description: String(description),
  private: Boolean(priv),
  cloneUrl: `https://github.com/${i % 3 === 0 ? 'annanowak' : 'demo-org'}/${name}.git`,
  webUrl: `https://github.com/${i % 3 === 0 ? 'annanowak' : 'demo-org'}/${name}`,
  updatedAt: new Date(Date.now() - (i * 3 + 1) * 86_400_000).toISOString()
}))

async function buildActivity(mockApi: Api): Promise<ActivityData> {
  const days = dayRange(new Date(), 371)
  const local = demoDays(7, 1)
  const remotes = accounts
    .filter((a) => a.kind === 'github' || a.kind === 'gitlab')
    .map((a, i) => ({ id: a.id, days: demoDays(31 + i * 17, 1.25) }))
  const merged = mergeActivity(days, local, remotes)
  const st = streaks(merged)
  const dash = await mockApi.dashboard()
  const projects = await mockApi.projectsList()
  const names = [
    ...projects.map((p) => ({ name: p.name, path: p.path, projectId: p.id as string | undefined })),
    { name: 'dotfiles', path: `${HOME}/Developer/dotfiles`, projectId: undefined },
    { name: 'blog', path: `${HOME}/Developer/blog`, projectId: undefined }
  ]
  const r = rand(99)
  const localTotal = [...local.values()].reduce((s, n) => s + n, 0)
  return {
    days: merged,
    sources: [
      { id: 'local', label: 'Lokalne repozytoria', kind: 'local', total: localTotal },
      ...accounts
        .filter((a) => a.kind === 'github' || a.kind === 'gitlab')
        .map((a) => ({
          id: a.id,
          label: `${VCS_LABELS[a.kind]} (${a.login})`,
          kind: a.kind,
          total: [...(remotes.find((x) => x.id === a.id)?.days.values() || [])].reduce((s, n) => s + n, 0)
        }))
    ],
    totalYear: sumYear(merged),
    week: sumLast(merged, 7),
    streak: st.current,
    longestStreak: st.longest,
    topRepos: names
      .map((n, i) => {
        const y1 = Math.round(localTotal / (i + 2) + r() * 20)
        return Object.assign({}, n, {
          y1,
          m3: Math.round(y1 * (0.2 + r() * 0.2)),
          d14: Math.round(y1 * (0.03 + r() * 0.05))
        })
      })
      .toSorted((a, b) => b.y1 - a.y1),
    recent: [
      ...dash.recent,
      {
        projectId: '',
        project: 'dotfiles',
        subject: 'Alias gl dla git log --graph',
        date: new Date(Date.now() - 5 * 3600_000).toISOString(),
        hash: 'a41c09e',
        path: `${HOME}/Developer/dotfiles`
      }
    ]
      .toSorted((a, b) => b.date.localeCompare(a.date))
      .slice(0, 10),
    identities: ['anna.nowak@example.com', 'anna.nowak@example.org', ...accounts.flatMap((a) => a.emails)]
      .filter((e, i, all) => all.indexOf(e) === i)
      .toSorted(),
    repos: projects.length + 14,
    updatedAt: new Date().toISOString(),
    refreshing: false
  }
}

async function configState(): Promise<ActivityConfigState> {
  return {
    config: clone(config),
    suggested: [`${HOME}/Developer`, `${HOME}/Projekty`, `${HOME}/code`],
    gitEmails: ['anna.nowak@example.com'],
    accountEmails: [...new Set(accounts.flatMap((a) => a.emails))],
    discovered: 14
  }
}

export const createVcsMockApi = (host: () => Api): VcsApi => ({
  async vcsAccounts() {
    await wait(80)
    return clone(accounts)
  },
  async vcsCliStatus() {
    await wait(150)
    return {
      gh: { installed: true, authenticated: true, user: 'annanowak' },
      glab: { installed: false, authenticated: false }
    }
  },
  async vcsConnect(input) {
    await wait(700)
    if (input.source === 'token' && !input.token?.trim()) throw new Error('Wklej token.')
    const login =
      input.kind === 'github' ? 'annanowak' : input.kind === 'bitbucket' ? input.username || 'anowak' : 'anna.nowak'
    const account: VcsAccount = {
      id: `vcs-${Math.random().toString(36).slice(2, 8)}`,
      kind: input.kind,
      url: normalizeInstanceUrl(input.kind, input.url) || 'https://git.example.com',
      login,
      name: 'Anna Nowak',
      userId: '4242',
      emails:
        input.kind === 'github'
          ? ['anna.nowak@example.com', ...githubNoreply(5821934, login)]
          : ['anna.nowak@example.com'],
      source: input.source || 'token',
      username: input.username,
      trackerId: input.alsoTracker ? 'trk-from-vcs' : undefined,
      addedAt: new Date().toISOString(),
      hasSecret: true
    }
    accounts = [
      ...accounts.filter((a) => !(a.kind === account.kind && a.url === account.url && a.login === account.login)),
      account
    ]
    return clone(account)
  },
  async vcsRemove(id) {
    await wait(80)
    accounts = accounts.filter((a) => a.id !== id)
  },
  async vcsRepos(_accountId, query) {
    await wait(350)
    const q = query?.trim().toLowerCase()
    return clone(q ? REPOS.filter((r) => `${r.fullName} ${r.description}`.toLowerCase().includes(q)) : REPOS)
  },
  async vcsClone({ repo, parentDir }) {
    const dir = parentDir || `${HOME}/Developer`
    const steps = [
      [0, 'Enumerating objects'],
      [35, 'Receiving objects'],
      [72, 'Receiving objects'],
      [100, 'Resolving deltas']
    ] as const
    await steps.reduce(
      (previous, [pct, stage]) =>
        previous.then(() => {
          emitLocal('vcs:clone', { repo: repo.fullName, line: `${stage}: ${pct}%` })
          return wait(450)
        }),
      Promise.resolve<void>(undefined)
    )
    return host().projectAdd(`${dir}/${repo.name}`)
  },
  async activity() {
    await wait(200)
    return buildActivity(host())
  },
  async activityConfig() {
    await wait(60)
    return configState()
  },
  async activityConfigSet(patch) {
    await wait(120)
    config = { ...config, ...patch }
    return configState()
  },
  async pickFolder() {
    await wait(100)
    return `${HOME}/code`
  }
})
