/*
 * This module implements the GitHub issue tracker client.
 * It maps GitHub issues to application tasks and performs issue operations through the API.
 * Task key: `owner/repo#number` (GitHub Issues); GitHub Enterprise works too (the API address is in the account). Statuses
 * are open, closed (completed) and closed (not_planned), as in the GitHub interface.
 */
import type { Task } from '@shared/types'
import type { Credentials, TrackerClient } from './index'
import { json, request, trimUrl } from './http'
import { splitRepoKey } from './format'

interface GithubIssue {
  number: number
  title: string
  url: string
  html_url: string
  state: string
  state_reason?: string | null
  updated_at: string
  assignee?: { login?: string } | null
  labels?: Array<string | { name: string }>
  body?: string | null
  comments?: number
  pull_request?: unknown
  repository?: { full_name?: string }
}

interface GithubComment {
  user?: { login?: string }
  created_at: string
  body?: string | null
}

interface GithubRepo {
  full_name: string
  has_issues?: boolean
  archived?: boolean
}

export function github({ account, secret }: Credentials): TrackerClient {
  const base = trimUrl(account.url || 'https://api.github.com')
  const headers = {
    Authorization: `Bearer ${secret}`,
    'X-GitHub-Api-Version': '2022-11-28',
    Accept: 'application/vnd.github+json'
  }
  const scope = (account.scope || []).map((s) => s.trim()).filter(Boolean)
  const inScope = (repo: string) =>
    !scope.length ||
    scope.some(
      (s) =>
        s.toLowerCase() === repo.toLowerCase() ||
        (!s.includes('/') && repo.toLowerCase().startsWith(`${s.toLowerCase()}/`))
    )
  const issuePath = (key: string) => {
    const k = splitRepoKey(key)
    if (!k) throw new Error('Numer zadania GitHub podaj jako właściciel/repo#123.')
    return `${base}/repos/${k.repo}/issues/${k.number}`
  }
  let me: Promise<string> | undefined
  const login = () => (me ??= request<{ login: string }>(`${base}/user`, { headers }).then((u) => u.login))
  const map = (i: GithubIssue, comments: GithubComment[] = []): Task => {
    const repo = i.repository?.full_name || /repos\/([^/]+\/[^/]+)\//.exec(i.url)?.[1] || ''
    return {
      key: `${repo}#${i.number}`,
      trackerId: account.id,
      trackerKind: 'github',
      title: i.title,
      status:
        i.state === 'open'
          ? 'Otwarte'
          : i.state_reason === 'not_planned'
            ? 'Zamknięte (nie będzie robione)'
            : 'Zamknięte',
      url: i.html_url,
      updated: i.updated_at,
      assignee: i.assignee?.login,
      labels: (i.labels || []).map((l) => (typeof l === 'string' ? l : l.name)),
      project: repo,
      description: i.body || '',
      comments: comments.map((c) => ({ author: c.user?.login || '', date: c.created_at, body: c.body || '' }))
    }
  }
  const get = async (key: string) => {
    const issue = await request<GithubIssue>(issuePath(key), { headers })
    const comments = issue.comments
      ? await request<GithubComment[]>(`${issuePath(key)}/comments?per_page=100`, { headers })
      : []
    return map(issue, comments)
  }
  return {
    async whoami() {
      return login()
    },
    async mine(since) {
      const after = since ? `&since=${encodeURIComponent(since)}` : ''
      const r = await request<GithubIssue[]>(
        `${base}/issues?filter=assigned&state=open&per_page=100&sort=updated${after}`,
        { headers }
      )
      return r
        .filter((i) => !i.pull_request)
        .map((i) => map(i))
        .filter((t) => inScope(t.project || ''))
    },
    get,
    async comment(key, markdown) {
      await request(`${issuePath(key)}/comments`, json('POST', { body: markdown }, headers))
    },
    async statuses(key) {
      const issue = await request<GithubIssue>(issuePath(key), { headers })
      const now =
        issue.state === 'open'
          ? 'open'
          : issue.state_reason === 'not_planned'
            ? 'closed:not_planned'
            : 'closed:completed'
      return [
        { id: 'open', name: 'Otwarte' },
        { id: 'closed:completed', name: 'Zamknięte — zrobione' },
        { id: 'closed:not_planned', name: 'Zamknięte — nie będzie robione' }
      ].map((s) => ({ id: s.id, name: s.name, current: s.id === now }))
    },
    async setStatus(key, statusId) {
      const [state, reason] = statusId.split(':')
      await request(
        issuePath(key),
        json(
          'PATCH',
          state === 'open' ? { state: 'open' } : { state: 'closed', state_reason: reason || 'completed' },
          headers
        )
      )
    },
    async assign(key, to) {
      if (to === null) {
        await request(issuePath(key), json('PATCH', { assignees: [] }, headers))
        return
      }
      await request(
        `${issuePath(key)}/assignees`,
        json('POST', { assignees: [to === 'me' ? await login() : to] }, headers)
      )
    },
    async projects() {
      if (scope.some((s) => s.includes('/')))
        return scope.filter((s) => s.includes('/')).map((s) => ({ id: s, key: s, name: s, suggested: true }))
      const fetchPage = async (page: number, seen: GithubRepo[]): Promise<GithubRepo[]> => {
        const r = await request<GithubRepo[]>(`${base}/user/repos?per_page=100&sort=updated&page=${page}`, { headers })
        const out = [...seen, ...r]
        if (r.length < 100 || page >= 3) return out
        return fetchPage(page + 1, out)
      }
      return (await fetchPage(1, []))
        .filter((r) => r.has_issues && !r.archived && inScope(r.full_name))
        .map((r) => ({ id: r.full_name, key: r.full_name, name: r.full_name }))
    },
    async createMeta(project) {
      const labels = await request<Array<{ name: string }>>(`${base}/repos/${project}/labels?per_page=100`, {
        headers
      }).catch(() => [])
      return { types: [], priorities: [], labels: labels.map((l) => ({ id: l.name, name: l.name })) }
    },
    async create(input) {
      const payload: Record<string, unknown> = { title: input.title, body: input.description || '' }
      if (input.labels?.length) payload.labels = input.labels
      const issue = await request<GithubIssue>(`${base}/repos/${input.project}/issues`, json('POST', payload, headers))
      return map(issue)
    },
    async search(query, project) {
      const q = query.trim()
      if (splitRepoKey(q)) return [await get(q)]
      const repos = project ? [project] : scope
      const qualifiers = repos.map((r) => (r.includes('/') ? `repo:${r}` : `org:${r}`)).join(' ')
      const r = await request<{ items?: GithubIssue[] }>(
        `${base}/search/issues?q=${encodeURIComponent(`${q} is:issue ${qualifiers}`.trim())}&per_page=50&sort=updated`,
        { headers }
      )
      return (r.items || []).filter((i) => !i.pull_request).map((i) => map(i))
    }
  }
}
