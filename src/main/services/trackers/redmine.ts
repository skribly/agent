/*
 * This module implements the Redmine issue tracker client.
 * It reads and changes issues, projects, statuses, assignments, and time entries.
 * Redmine REST API (JSON): task changes go through PUT /issues/:id.json, time through /time_entries.json. allowed_statuses
 * (Redmine 5+) respects workflow and role, older versions use the full status list. An empty assigned_to_id clears the
 * assignment. The full filter form (f[]/op/v) works in older Redmine versions too. A file for a comment goes to
 * POST /uploads.json (raw bytes, same API key) and is attached to the issue with the returned token; the link points
 * at the attachment's download address (the upload id on Redmine 3.4+, otherwise the issue's newest attachment of that
 * name).
 */
import type { Task, TaskAttachment, TrackerOption } from '@shared/types'
import type { Credentials, TrackerClient, TrackerUpload } from './index'
import { json, request, TrackerError, trimUrl } from './http'

interface RedmineNamed {
  id: number
  name: string
  is_default?: boolean
  active?: boolean
}

interface RedmineUser {
  id: number
  firstname: string
  lastname: string
  login: string
}

interface RedmineAttachment {
  filename?: string
  filesize?: number
  content_type?: string
  content_url?: string
}

export const redmineAttachments = (list: RedmineAttachment[] | undefined): TaskAttachment[] =>
  (list || [])
    .filter((a) => a.filename && a.content_url)
    .map((a) => ({ name: a.filename ?? '', url: a.content_url ?? '', size: a.filesize, mime: a.content_type }))

interface RedmineIssue {
  id: number
  subject: string
  status?: RedmineNamed
  priority?: { name?: string }
  updated_on: string
  assigned_to?: { name?: string }
  tracker?: { name?: string }
  project?: { name?: string }
  description?: string
  journals?: Array<{ notes?: string; user?: { name?: string }; created_on: string }>
  allowed_statuses?: RedmineNamed[]
  attachments?: RedmineAttachment[]
}

interface RedmineProject {
  id: number
  identifier: string
  name: string
  status?: number
  parent?: { name: string }
}

interface RedminePage {
  projects: RedmineProject[]
  total_count: number
}

const id = (key: string) => encodeURIComponent(key.trim().replace(/^#/, ''))
const option = (o: RedmineNamed): TrackerOption => ({ id: String(o.id), name: o.name })
const withCurrent = (o: RedmineNamed, current: boolean): TrackerOption => ({ ...option(o), current })

export function redmine({ account, secret }: Credentials): TrackerClient {
  const base = trimUrl(account.url)
  const headers = { 'X-Redmine-API-Key': secret }
  const update = (key: string, issue: Record<string, unknown>) =>
    request<void>(`${base}/issues/${id(key)}.json`, json('PUT', { issue }, headers))
  let me: Promise<RedmineUser> | undefined
  const current = () =>
    (me ??= request<{ user: RedmineUser }>(`${base}/users/current.json`, { headers }).then((r) => r.user))
  const map = (i: RedmineIssue): Task => ({
    key: String(i.id),
    trackerId: account.id,
    trackerKind: 'redmine',
    title: i.subject,
    status: i.status?.name || '',
    priority: i.priority?.name,
    url: `${base}/issues/${i.id}`,
    updated: i.updated_on,
    assignee: i.assigned_to?.name,
    labels: i.tracker?.name ? [i.tracker.name] : [],
    project: i.project?.name,
    description: i.description || '',
    attachments: i.attachments ? redmineAttachments(i.attachments) : undefined,
    comments: (i.journals || [])
      .filter((j) => j.notes)
      .map((j) => ({ author: j.user?.name || '', date: j.created_on, body: j.notes ?? '' }))
  })
  const get = async (key: string) =>
    map(
      (
        await request<{ issue: RedmineIssue }>(`${base}/issues/${id(key)}.json?include=journals,attachments`, {
          headers
        })
      ).issue
    )
  return {
    downloadHeaders: headers,
    async whoami() {
      const u = await current()
      return `${u.firstname} ${u.lastname}`.trim() || u.login
    },
    async mine(since) {
      const after = since ? `&updated_on=${encodeURIComponent(`>=${since.slice(0, 19)}Z`)}` : ''
      const r = await request<{ issues: RedmineIssue[] }>(
        `${base}/issues.json?assigned_to_id=me&status_id=open&sort=updated_on:desc&limit=100${after}`,
        { headers }
      )
      return r.issues.map(map)
    },
    get,
    async comment(key, markdown) {
      await update(key, { notes: markdown })
    },
    async upload(key, file: TrackerUpload) {
      const r = await request<{ upload?: { id?: number; token?: string } }>(
        `${base}/uploads.json?filename=${encodeURIComponent(file.name)}`,
        {
          method: 'POST',
          body: new Uint8Array(file.data),
          headers: { ...headers, 'Content-Type': 'application/octet-stream' },
          timeoutMs: 60_000
        }
      )
      const token = r?.upload?.token
      if (!token) throw new TrackerError('Redmine nie zwrócił tokenu przesłanego pliku.')
      await update(key, { uploads: [{ token, filename: file.name, content_type: file.type }] })
      const label = file.name.replace(/[[\]]/g, '')
      if (r.upload?.id)
        return `[${label}](${base}/attachments/download/${r.upload.id}/${encodeURIComponent(file.name)})`
      const issue = await request<{ issue: RedmineIssue }>(`${base}/issues/${id(key)}.json?include=attachments`, {
        headers
      })
      const attached = (issue.issue.attachments || []).findLast((a) => a.filename === file.name)
      if (!attached?.content_url) throw new TrackerError('Redmine nie zwrócił odnośnika do załącznika.')
      return `[${label}](${attached.content_url})`
    },
    async statuses(key) {
      const issue = (
        await request<{ issue: RedmineIssue }>(`${base}/issues/${id(key)}.json?include=allowed_statuses`, { headers })
      ).issue
      const list: RedmineNamed[] = issue.allowed_statuses?.length
        ? issue.allowed_statuses
        : (await request<{ issue_statuses: RedmineNamed[] }>(`${base}/issue_statuses.json`, { headers })).issue_statuses
      const all = list.map(option)
      const status = issue.status
      if (status && !all.some((s) => s.id === String(status.id))) all.unshift(option(status))
      return all.map((s) => ({ id: s.id, name: s.name, current: s.id === String(issue.status?.id) }))
    },
    async setStatus(key, statusId) {
      await update(key, { status_id: Number(statusId) || statusId })
    },
    async assign(key, to) {
      const user = to === 'me' ? (await current()).id : to
      await update(key, { assigned_to_id: user ?? '' })
    },
    async projects() {
      const page = async (offset: number, seen: RedmineProject[]): Promise<RedmineProject[]> => {
        const r = await request<RedminePage>(`${base}/projects.json?limit=100&offset=${offset}`, { headers })
        const out = [...seen, ...r.projects]
        if (out.length >= r.total_count || !r.projects.length || offset + 100 >= 500) return out
        return page(offset + 100, out)
      }
      return (await page(0, []))
        .filter((p) => p.status === undefined || p.status === 1)
        .map((p) => ({ id: String(p.id), key: p.identifier, name: p.parent ? `${p.parent.name} › ${p.name}` : p.name }))
    },
    async createMeta(project) {
      const [p, priorities] = await Promise.all([
        request<{ project: { trackers?: RedmineNamed[] } }>(
          `${base}/projects/${encodeURIComponent(project)}.json?include=trackers`,
          { headers }
        ),
        request<{ issue_priorities?: RedmineNamed[] }>(`${base}/enumerations/issue_priorities.json`, {
          headers
        }).catch(() => ({ issue_priorities: [] as RedmineNamed[] }))
      ])
      return {
        types: (p.project.trackers || []).map(option),
        priorities: (priorities.issue_priorities || []).map((o) => withCurrent(o, Boolean(o.is_default))),
        labels: []
      }
    },
    async create(input) {
      const issue: Record<string, unknown> = {
        project_id: Number(input.project) || input.project,
        subject: input.title,
        description: input.description || ''
      }
      if (input.type) issue.tracker_id = Number(input.type)
      if (input.priority) issue.priority_id = Number(input.priority)
      const r = await request<{ issue: RedmineIssue }>(`${base}/issues.json`, json('POST', { issue }, headers))
      return map(r.issue)
    },
    async activities() {
      const r = await request<{ time_entry_activities?: RedmineNamed[] }>(
        `${base}/enumerations/time_entry_activities.json`,
        { headers }
      )
      return (r.time_entry_activities || [])
        .filter((a) => a.active !== false)
        .map((a) => withCurrent(a, Boolean(a.is_default)))
    },
    async logTime(key, entry) {
      const time_entry: Record<string, unknown> = {
        issue_id: Number(key.replace(/^#/, '')),
        hours: entry.hours,
        comments: (entry.comment || '').slice(0, 1024)
      }
      if (entry.date) time_entry.spent_on = entry.date
      if (entry.activityId) time_entry.activity_id = Number(entry.activityId)
      await request<void>(`${base}/time_entries.json`, json('POST', { time_entry }, headers))
    },
    async search(query, project) {
      const q = query.trim()
      if (/^#?\d+$/.test(q)) return [await get(q)]
      const params = new URLSearchParams({ set_filter: '1', sort: 'updated_on:desc', limit: '50' })
      params.append('f[]', 'status_id')
      params.set('op[status_id]', '*')
      params.append('f[]', 'subject')
      params.set('op[subject]', '~')
      params.append('v[subject][]', q)
      if (project) params.set('project_id', project)
      const r = await request<{ issues: RedmineIssue[] }>(`${base}/issues.json?${params}`, { headers })
      return r.issues.map(map)
    }
  }
}
