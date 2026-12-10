/*
 * This module implements the Linear issue tracker client through GraphQL.
 * It maps Linear issues to application tasks and performs issue mutations and queries.
 * Linear GraphQL: mutations take an identifier (ABC-12) or the task UUID; the team is where tasks are created.
 * searchIssues replaced the deprecated issueSearch, older schemas are handled as a fallback.
 * A file for a comment goes through the fileUpload mutation, which answers an upload address and the asset address;
 * the bytes go with PUT to the upload address only when it and the asset address are https on linear.app, without the
 * Linear token, and the Markdown shows the image at the asset address (uploads.linear.app).
 */
import type { Task } from '@shared/types'
import type { Credentials, TrackerClient } from './index'
import { request } from './http'

const FIELDS =
  'identifier title url updatedAt priorityLabel description state { name } assignee { name } team { name } labels { nodes { name } }'
const STATE_ORDER = ['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled']
export const LINEAR_PRIORITIES = [
  { id: '0', name: 'Bez priorytetu' },
  { id: '1', name: 'Pilny' },
  { id: '2', name: 'Wysoki' },
  { id: '3', name: 'Średni' },
  { id: '4', name: 'Niski' }
]

interface LinearIssue {
  identifier: string
  title: string
  state?: { id?: string; name?: string }
  priorityLabel?: string
  url: string
  updatedAt: string
  assignee?: { name?: string }
  labels?: { nodes?: Array<{ name: string }> }
  team?: { name?: string }
  description?: string
  comments?: { nodes?: Array<{ user?: { name?: string }; createdAt: string; body: string }> }
}

interface LinearState {
  id: string
  name: string
  type: string
  position: number
}

interface LinearLabel {
  id: string
  name: string
  team?: { id: string }
}

interface LinearSuccess {
  success?: boolean
}

export function onLinear(address: string): boolean {
  try {
    const url = new URL(address)
    return url.protocol === 'https:' && (url.hostname === 'linear.app' || url.hostname.endsWith('.linear.app'))
  } catch {
    return false
  }
}

export function linear({ account, secret }: Credentials): TrackerClient {
  const gql = <T>(query: string, variables: Record<string, unknown> = {}) =>
    request<{ data: T; errors?: Array<{ message: string }> }>('https://api.linear.app/graphql', {
      method: 'POST',
      headers: { Authorization: secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables })
    }).then((r) => {
      if (r.errors?.length) throw new Error(`Linear: ${r.errors[0].message}`)
      return r.data
    })
  const map = (i: LinearIssue): Task => ({
    key: i.identifier,
    trackerId: account.id,
    trackerKind: 'linear',
    title: i.title,
    status: i.state?.name || '',
    priority: i.priorityLabel,
    url: i.url,
    updated: i.updatedAt,
    assignee: i.assignee?.name,
    labels: (i.labels?.nodes || []).map((l) => l.name),
    project: i.team?.name,
    description: i.description || '',
    comments: (i.comments?.nodes || []).map((c) => ({
      author: c.user?.name || '',
      date: c.createdAt,
      body: c.body
    }))
  })
  const update = async (key: string, input: Record<string, unknown>) => {
    const d = await gql<{ issueUpdate?: LinearSuccess }>(
      'mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }',
      { id: key, input }
    )
    if (!d.issueUpdate?.success) throw new Error('Linear nie zapisał zmiany zadania.')
  }
  const get = async (key: string) => {
    const d = await gql<{ issue: LinearIssue }>(
      `query($id: String!) { issue(id: $id) { ${FIELDS} comments { nodes { body createdAt user { name } } } } }`,
      { id: key }
    )
    return map(d.issue)
  }
  return {
    async whoami() {
      return (await gql<{ viewer: { name: string } }>('{ viewer { name } }')).viewer.name
    },
    async mine(since) {
      const d = await gql<{ viewer: { assignedIssues: { nodes: LinearIssue[] } } }>(
        `{ viewer { assignedIssues(first: 100, orderBy: updatedAt, filter: { state: { type: { nin: ["completed", "canceled"] } }${since ? `, updatedAt: { gt: "${since}" }` : ''} }) { nodes { ${FIELDS} } } } }`
      )
      return d.viewer.assignedIssues.nodes.map(map)
    },
    get,
    async upload(_key, file) {
      const d = await gql<{
        fileUpload?: {
          success?: boolean
          uploadFile?: { uploadUrl?: string; assetUrl?: string; headers?: Array<{ key: string; value: string }> }
        }
      }>(
        'mutation($contentType: String!, $filename: String!, $size: Int!) { fileUpload(contentType: $contentType, filename: $filename, size: $size) { success uploadFile { uploadUrl assetUrl headers { key value } } } }',
        { contentType: file.type || 'application/octet-stream', filename: file.name, size: file.data.byteLength }
      )
      const target = d.fileUpload?.uploadFile
      if (!d.fileUpload?.success || !target?.uploadUrl || !target.assetUrl)
        throw new Error('Linear nie zwrócił adresu do przesłania pliku.')
      if (!onLinear(target.uploadUrl) || !onLinear(target.assetUrl))
        throw new Error('Linear zwrócił adres przesyłania spoza linear.app.')
      const headers: Record<string, string> = { 'Content-Type': file.type || 'application/octet-stream' }
      for (const h of target.headers ?? []) headers[h.key] = h.value
      await request<unknown>(target.uploadUrl, {
        method: 'PUT',
        body: new Uint8Array(file.data),
        headers,
        timeoutMs: 60_000
      })
      const label = file.name.replace(/[[\]]/g, '')
      return `![${label}](${target.assetUrl})`
    },
    async comment(key, markdown) {
      const { issue } = await gql<{ issue: { id: string } }>('query($id: String!) { issue(id: $id) { id } }', {
        id: key
      })
      const d = await gql<{ commentCreate?: LinearSuccess }>(
        'mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }',
        {
          input: { issueId: issue.id, body: markdown }
        }
      )
      if (!d.commentCreate?.success) throw new Error('Linear nie zapisał komentarza.')
    },
    async statuses(key) {
      const { issue } = await gql<{ issue: { state?: { id?: string }; team: { states: { nodes: LinearState[] } } } }>(
        'query($id: String!) { issue(id: $id) { state { id } team { states { nodes { id name type position } } } } }',
        { id: key }
      )
      return [...issue.team.states.nodes]
        .toSorted((a, b) => STATE_ORDER.indexOf(a.type) - STATE_ORDER.indexOf(b.type) || a.position - b.position)
        .map((s) => ({ id: s.id, name: s.name, current: s.id === issue.state?.id }))
    },
    async setStatus(key, statusId) {
      await update(key, { stateId: statusId })
    },
    async assign(key, to) {
      const assigneeId = to === 'me' ? (await gql<{ viewer: { id: string } }>('{ viewer { id } }')).viewer.id : to
      await update(key, { assigneeId })
    },
    async projects() {
      const d = await gql<{ teams: { nodes: Array<{ id: string; key: string; name: string }> } }>(
        '{ teams(first: 100) { nodes { id key name } } }'
      )
      return d.teams.nodes.map((t) => ({ id: t.id, key: t.key, name: `${t.name} (${t.key})` }))
    },
    async createMeta(team) {
      const d = await gql<{ issueLabels: { nodes: LinearLabel[] } }>(
        '{ issueLabels(first: 250) { nodes { id name team { id } } } }'
      ).catch(() => ({
        issueLabels: { nodes: [] as LinearLabel[] }
      }))
      return {
        types: [],
        priorities: LINEAR_PRIORITIES,
        labels: d.issueLabels.nodes
          .filter((l) => !l.team || l.team.id === team)
          .map((l) => ({ id: l.id, name: l.name }))
      }
    },
    async create(input) {
      const payload: Record<string, unknown> = { teamId: input.project, title: input.title }
      if (input.description?.trim()) payload.description = input.description
      if (input.priority) payload.priority = Number(input.priority)
      if (input.labels?.length) payload.labelIds = input.labels
      const d = await gql<{ issueCreate?: LinearSuccess & { issue: LinearIssue } }>(
        `mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { ${FIELDS} } } }`,
        { input: payload }
      )
      if (!d.issueCreate?.success) throw new Error('Linear nie utworzył zadania.')
      return map(d.issueCreate.issue)
    },
    async search(query, team) {
      const q = query.trim()
      const hit = /^[A-Z][A-Z0-9]*-\d+$/i.test(q) ? await get(q.toUpperCase()).catch(() => undefined) : undefined
      const filter = team
        ? { team: /^[0-9a-f-]{36}$/i.test(team) ? { id: { eq: team } } : { key: { eq: team.toUpperCase() } } }
        : undefined
      const nodes: LinearIssue[] = await gql<{ searchIssues: { nodes: LinearIssue[] } }>(
        `query($term: String!, $filter: IssueFilter) { searchIssues(term: $term, first: 50, filter: $filter) { nodes { ${FIELDS} } } }`,
        { term: q, filter }
      )
        .then((d) => d.searchIssues.nodes)
        .catch(() =>
          gql<{ issueSearch: { nodes: LinearIssue[] } }>(
            `query($q: String!, $filter: IssueFilter) { issueSearch(query: $q, first: 50, filter: $filter) { nodes { ${FIELDS} } } }`,
            { q, filter }
          ).then((d) => d.issueSearch.nodes)
        )
      const found = nodes.map(map)
      return hit ? [hit, ...found.filter((t) => t.key !== hit.key)] : found
    }
  }
}
