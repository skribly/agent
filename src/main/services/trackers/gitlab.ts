/*
 * This module implements the GitLab issue tracker client.
 * It maps GitLab issues to application tasks and performs issue operations through the API.
 * Task key: `group/project#iid`. API v4; work time goes through add_spent_time (no activity kind). Assignee [0] clears all
 * assignments. A file for a comment goes to the project's uploads, which answer with the Markdown that shows it.
 */
import type { Task } from '@shared/types'
import type { Credentials, TrackerClient } from './index'
import { json, request, trimUrl, TrackerError } from './http'
import { gitlabDuration, splitRepoKey } from './format'

interface GitlabIssue {
  iid: number
  title: string
  state: string
  web_url: string
  updated_at: string
  assignee?: { name?: string } | null
  labels?: string[]
  description?: string | null
  references?: { full?: string }
}

interface GitlabNote {
  system?: boolean
  author?: { name?: string }
  created_at: string
  body: string
}

interface GitlabUser {
  id: number
  name: string
}

interface GitlabProject {
  path_with_namespace: string
  name_with_namespace?: string
}

export function gitlabProject(path: string): string | undefined {
  for (const part of path.split(/[\n\r\u2028\u2029]/)) {
    const start = part.indexOf('/')
    if (start < 0) continue
    const end = Math.max(part.lastIndexOf('/-/issues/'), part.lastIndexOf('/-/work_items/'))
    if (end >= start + 2) return part.slice(start + 1, end)
  }
  return undefined
}

export function gitlab({ account, secret }: Credentials): TrackerClient {
  const base = `${trimUrl(account.url || 'https://gitlab.com')}/api/v4`
  const headers = { 'PRIVATE-TOKEN': secret }
  const scope = (account.scope || []).map((s) => s.trim()).filter(Boolean)
  const inScope = (project: string) =>
    !scope.length ||
    scope.some(
      (s) => project.toLowerCase() === s.toLowerCase() || project.toLowerCase().startsWith(`${s.toLowerCase()}/`)
    )
  const issuePath = (key: string) => {
    const k = splitRepoKey(key)
    if (!k) throw new Error('Numer zadania GitLab podaj jako grupa/projekt#123.')
    return `${base}/projects/${encodeURIComponent(k.repo)}/issues/${k.number}`
  }
  let me: Promise<GitlabUser> | undefined
  const user = () => (me ??= request<GitlabUser>(`${base}/user`, { headers }))
  const map = (i: GitlabIssue, notes: GitlabNote[] = []): Task => {
    const project = gitlabProject(new URL(i.web_url).pathname) || i.references?.full?.replace(/#\d+$/, '') || ''
    return {
      key: `${project}#${i.iid}`,
      trackerId: account.id,
      trackerKind: 'gitlab',
      title: i.title,
      status: i.state === 'opened' ? 'Otwarte' : 'Zamknięte',
      url: i.web_url,
      updated: i.updated_at,
      assignee: i.assignee?.name,
      labels: i.labels || [],
      project,
      description: i.description || '',
      comments: notes
        .filter((n) => !n.system)
        .map((n) => ({ author: n.author?.name || '', date: n.created_at, body: n.body }))
    }
  }
  const get = async (key: string) => {
    const issue = await request<GitlabIssue>(issuePath(key), { headers })
    const notes = await request<GitlabNote[]>(`${issuePath(key)}/notes?per_page=100&sort=asc`, { headers }).catch(
      () => []
    )
    return map(issue, notes)
  }
  return {
    async whoami() {
      return (await user()).name
    },
    async mine(since) {
      const after = since ? `&updated_after=${encodeURIComponent(since)}` : ''
      const r = await request<GitlabIssue[]>(
        `${base}/issues?scope=assigned_to_me&state=opened&per_page=100&order_by=updated_at${after}`,
        { headers }
      )
      return r.map((i) => map(i)).filter((t) => inScope(t.project || ''))
    },
    get,
    async comment(key, markdown) {
      await request(`${issuePath(key)}/notes`, json('POST', { body: markdown }, headers))
    },
    async upload(key, file) {
      const k = splitRepoKey(key)
      if (!k) throw new Error('Numer zadania GitLab podaj jako grupa/projekt#123.')
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(file.data)], { type: file.type }), file.name)
      const r = await request<{ markdown?: string }>(`${base}/projects/${encodeURIComponent(k.repo)}/uploads`, {
        method: 'POST',
        body: form,
        headers,
        timeoutMs: 60_000
      })
      if (!r?.markdown) throw new TrackerError('GitLab nie zwrócił odnośnika do pliku.')
      return r.markdown
    },
    async statuses(key) {
      const issue = await request<GitlabIssue>(issuePath(key), { headers })
      return [
        { id: 'opened', name: 'Otwarte' },
        { id: 'closed', name: 'Zamknięte' }
      ].map((s) => ({ id: s.id, name: s.name, current: s.id === issue.state }))
    },
    async setStatus(key, statusId) {
      await request(issuePath(key), json('PUT', { state_event: statusId === 'closed' ? 'close' : 'reopen' }, headers))
    },
    async assign(key, to) {
      const id = to === 'me' ? (await user()).id : to === null ? 0 : Number(to)
      await request(issuePath(key), json('PUT', { assignee_ids: [id] }, headers))
    },
    async projects() {
      if (scope.length) {
        const exact = scope.filter((s) => s.includes('/'))
        if (exact.length === scope.length) return exact.map((s) => ({ id: s, key: s, name: s, suggested: true }))
      }
      const r = await request<GitlabProject[]>(
        `${base}/projects?membership=true&min_access_level=10&archived=false&with_issues_enabled=true&order_by=last_activity_at&per_page=100&simple=true`,
        { headers }
      )
      return r
        .filter((p) => inScope(p.path_with_namespace))
        .map((p) => ({
          id: p.path_with_namespace,
          key: p.path_with_namespace,
          name: p.name_with_namespace || p.path_with_namespace
        }))
    },
    async createMeta(project) {
      const labels = await request<Array<{ name: string }>>(
        `${base}/projects/${encodeURIComponent(project)}/labels?per_page=100`,
        {
          headers
        }
      ).catch(() => [])
      return {
        types: [
          { id: 'issue', name: 'Zadanie (issue)', current: true },
          { id: 'incident', name: 'Incydent' }
        ],
        priorities: [],
        labels: labels.map((l) => ({ id: l.name, name: l.name }))
      }
    },
    async create(input) {
      const payload: Record<string, unknown> = { title: input.title, description: input.description || '' }
      if (input.type) payload.issue_type = input.type
      if (input.labels?.length) payload.labels = input.labels.join(',')
      const issue = await request<GitlabIssue>(
        `${base}/projects/${encodeURIComponent(input.project)}/issues`,
        json('POST', payload, headers)
      )
      return map(issue)
    },
    async logTime(key, entry) {
      const payload: Record<string, unknown> = { duration: gitlabDuration(entry.hours) }
      if (entry.comment?.trim()) payload.summary = entry.comment.trim()
      await request(`${issuePath(key)}/add_spent_time`, json('POST', payload, headers))
    },
    async search(query, project) {
      const q = query.trim()
      if (splitRepoKey(q)) return [await get(q)]
      const params = new URLSearchParams({ search: q, per_page: '50', order_by: 'updated_at', in: 'title,description' })
      const url = project
        ? `${base}/projects/${encodeURIComponent(project)}/issues?${params}`
        : `${base}/issues?scope=all&${params}`
      const r = await request<GitlabIssue[]>(url, { headers })
      return r.map((i) => map(i)).filter((t) => project || inScope(t.project || ''))
    }
  }
}
