/*
 * This module implements the Jira Cloud and Jira Server tracker clients.
 * It converts task data and Markdown for the matching Jira API version.
 * Jira Cloud: email + API token (Basic), API v3 with ADF descriptions. Jira Server/Data Center: personal token (Bearer),
 * API v2 with text (wiki) descriptions. In Jira a status changes by a workflow transition, so the list depends on the task
 * and permissions. The assignee is an accountId on Cloud and a user name on Server/DC; null clears it. A task number is
 * fetched directly because `key = X` in JQL fails when the task does not exist. A file for a comment becomes an issue
 * attachment (with the X-Atlassian-Token header Jira asks for) and is linked from the comment.
 */
import type { Task, TaskAttachment } from '@shared/types'
import type { Credentials, TrackerClient } from './index'
import type { AdfNode } from './http'
import { adfToText, json, request, trimUrl, TrackerError } from './http'
import { jiraStarted, jqlString, markdownToAdf, markdownToJiraWiki } from './format'

interface JiraNamed {
  id: string | number
  name: string
  displayName?: string
}

interface JiraComment {
  author?: JiraNamed
  created: string
  body?: AdfNode | string
}

interface JiraAttachment {
  filename?: string
  content?: string
  size?: number
  mimeType?: string
}

export const jiraAttachments = (list: JiraAttachment[] | undefined): TaskAttachment[] =>
  (list || [])
    .filter((a) => a.filename && a.content)
    .map((a) => ({ name: a.filename ?? '', url: a.content ?? '', size: a.size, mime: a.mimeType }))

interface JiraIssue {
  key: string
  fields: {
    summary: string
    status?: JiraNamed
    priority?: JiraNamed
    updated: string
    labels?: string[]
    assignee?: JiraNamed
    project?: JiraNamed
    description?: AdfNode | string
    comment?: { comments?: JiraComment[] }
    issuetype?: JiraNamed
    attachment?: JiraAttachment[]
  }
}

interface JiraUser {
  displayName: string
  name: string
  accountId: string
}

interface JiraTransition {
  id: string | number
  name: string
  to?: JiraNamed
}

interface JiraProject {
  key: string
  name: string
}

interface JiraType {
  id: string | number
  name: string
  subtask?: boolean
}

interface JiraPriority {
  id: string | number
  name: string
}

const text = (v: AdfNode | string | undefined) => (typeof v === 'string' ? v : adfToText(v).trim())

export function jira({ account, secret }: Credentials): TrackerClient {
  const base = trimUrl(account.url)
  const cloud = Boolean(account.user)
  const api = cloud ? `${base}/rest/api/3` : `${base}/rest/api/2`
  const headers: Record<string, string> = cloud
    ? { Authorization: `Basic ${Buffer.from(`${account.user}:${secret}`).toString('base64')}` }
    : { Authorization: `Bearer ${secret}` }
  const fields = 'summary,status,priority,updated,labels,assignee,project,description,comment,issuetype,attachment'
  const body = (markdown: string) => (cloud ? markdownToAdf(markdown) : markdownToJiraWiki(markdown))
  const issueUrl = (key: string) => `${api}/issue/${encodeURIComponent(key.trim())}`
  let me: Promise<JiraUser> | undefined
  const myself = () => (me ??= request<JiraUser>(`${api}/myself`, { headers }))
  const map = (i: JiraIssue): Task => ({
    key: i.key,
    trackerId: account.id,
    trackerKind: 'jira',
    title: i.fields.summary,
    status: i.fields.status?.name || '',
    priority: i.fields.priority?.name,
    url: `${base}/browse/${i.key}`,
    updated: i.fields.updated,
    assignee: i.fields.assignee?.displayName,
    labels: [i.fields.issuetype?.name, ...(i.fields.labels || [])].filter((l): l is string => Boolean(l)),
    project: i.fields.project?.name,
    description: text(i.fields.description),
    attachments: jiraAttachments(i.fields.attachment),
    comments: (i.fields.comment?.comments || []).map((c) => ({
      author: c.author?.displayName || '',
      date: c.created,
      body: text(c.body)
    }))
  })
  const search = async (jql: string, max = 100) => {
    const q = encodeURIComponent(jql)
    const url = cloud
      ? `${api}/search/jql?jql=${q}&fields=${fields}&maxResults=${max}`
      : `${api}/search?jql=${q}&fields=${fields}&maxResults=${max}`
    return ((await request<{ issues?: JiraIssue[] }>(url, { headers })).issues || []).map(map)
  }
  const get = async (key: string) => map(await request<JiraIssue>(`${issueUrl(key)}?fields=${fields}`, { headers }))
  return {
    downloadHeaders: headers,
    async whoami() {
      const r = await myself()
      return r.displayName || r.name
    },
    async mine(since) {
      const minutes = since ? Math.max(1, Math.ceil((Date.now() - Date.parse(since)) / 60_000) + 1) : 0
      const after = minutes ? ` AND updated >= "-${minutes}m"` : ''
      return search(`assignee = currentUser() AND statusCategory != Done${after} ORDER BY updated DESC`)
    },
    get,
    async comment(key, markdown) {
      await request(`${issueUrl(key)}/comment`, json('POST', { body: body(markdown) }, headers))
    },
    async upload(key, file) {
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(file.data)], { type: file.type }), file.name)
      const r = await request<Array<{ filename?: string; content?: string }>>(`${issueUrl(key)}/attachments`, {
        method: 'POST',
        body: form,
        headers: { ...headers, 'X-Atlassian-Token': 'no-check' },
        timeoutMs: 60_000
      })
      const attached = r?.[0]
      if (!attached?.content) throw new TrackerError('Jira nie zwróciła odnośnika do załącznika.')
      return `[${(attached.filename || file.name).replace(/[[\]]/g, '')}](${attached.content})`
    },
    async statuses(key) {
      const [issue, r] = await Promise.all([
        request<{ fields?: { status?: JiraNamed } }>(`${issueUrl(key)}?fields=status`, { headers }),
        request<{ transitions?: JiraTransition[] }>(`${issueUrl(key)}/transitions`, { headers })
      ])
      const current = issue.fields?.status
      const list = (r.transitions || []).map((t) => ({
        id: String(t.id),
        name: t.to?.name && t.to.name !== t.name ? `${t.name} → ${t.to.name}` : t.name
      }))
      return current ? [{ id: `current:${current.id}`, name: current.name, current: true }, ...list] : list
    },
    async setStatus(key, statusId) {
      if (statusId.startsWith('current:')) return
      await request(`${issueUrl(key)}/transitions`, json('POST', { transition: { id: statusId } }, headers))
    },
    async assign(key, to) {
      const who = to === 'me' ? await myself() : undefined
      const payload = cloud ? { accountId: who ? who.accountId : to } : { name: who ? who.name : to }
      await request(`${issueUrl(key)}/assignee`, json('PUT', payload, headers))
    },
    async projects() {
      const list: JiraProject[] = cloud
        ? (
            await request<{ values?: JiraProject[] }>(
              `${api}/project/search?maxResults=100&orderBy=name&action=create`,
              { headers }
            )
          ).values || []
        : await request<JiraProject[]>(`${api}/project`, { headers })
      return list.map((p) => ({ id: p.key, key: p.key, name: `${p.name} (${p.key})` }))
    },
    async createMeta(project) {
      const [types, priorities] = await Promise.all([
        request<{ issueTypes?: JiraType[]; values?: JiraType[] }>(
          `${api}/issue/createmeta/${encodeURIComponent(project)}/issuetypes`,
          { headers }
        ),
        request<JiraPriority[] | { values?: JiraPriority[] }>(`${api}/priority`, { headers }).catch(() => [])
      ])
      const typeList: JiraType[] = types.issueTypes || types.values || []
      return {
        types: typeList.filter((t) => !t.subtask).map((t) => ({ id: String(t.id), name: t.name })),
        priorities: (Array.isArray(priorities) ? priorities : priorities.values || []).map((p) => ({
          id: String(p.id),
          name: p.name
        })),
        labels: []
      }
    },
    async create(input) {
      const f: Record<string, unknown> = {
        project: { key: input.project },
        summary: input.title,
        issuetype: input.type ? { id: input.type } : { name: 'Task' }
      }
      if (input.description?.trim()) f.description = body(input.description)
      if (input.priority) f.priority = { id: input.priority }
      if (input.labels?.length) f.labels = input.labels.map((l) => l.trim().replace(/\s+/g, '-')).filter(Boolean)
      const r = await request<{ key: string }>(`${api}/issue`, json('POST', { fields: f }, headers))
      return get(r.key)
    },
    async logTime(key, entry) {
      const payload: Record<string, unknown> = {
        timeSpentSeconds: Math.round(entry.hours * 3600),
        started: jiraStarted(entry.date)
      }
      if (entry.comment?.trim()) payload.comment = body(entry.comment)
      await request(`${issueUrl(key)}/worklog`, json('POST', payload, headers))
    },
    async search(query, project) {
      const q = query.trim()
      const clauses: string[] = []
      if (project) clauses.push(`project = ${jqlString(project)}`)
      clauses.push(`text ~ ${jqlString(q)}`)
      const [hit, found] = await Promise.all([
        /^[A-Z][A-Z0-9_]+-\d+$/i.test(q) ? get(q.toUpperCase()).catch(() => undefined) : undefined,
        search(`${clauses.join(' AND ')} ORDER BY updated DESC`, 50).catch((e) =>
          /^[A-Z][A-Z0-9_]+-\d+$/i.test(q) ? [] : Promise.reject(e)
        )
      ])
      return hit ? [hit, ...found.filter((t) => t.key !== hit.key)] : found
    }
  }
}
