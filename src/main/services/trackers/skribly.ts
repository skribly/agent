/*
 * The Skribly Tracker adapter of the Agent's TrackerClient interface, built on createTrackerClient from
 * @skribly/core/client. Skribly Tracker is the default tracker of the ecosystem; its API v1 (Bearer token) is the
 * contract that core's client checks every answer against, so this file only turns the typed results into the
 * Agent's Task and TrackerOption.
 *
 * Every request goes through netFetch() under the "trackers" entry of the privacy sheet, so the offline switch
 * stands in front of it. A connection failure or an HTTP error becomes the same TrackerError text the other
 * trackers show (httpMessage), an answer that is not JSON keeps its message from trackers/http.ts, and an answer
 * that leaves the contract (TrackerContractError) becomes a TrackerError that says the tracker answered something
 * the Agent does not understand. The token is passed to the client as today's Bearer header and goes nowhere else.
 * logTime and activities keep their behaviour; a type, priority or activity the contract does not know is refused
 * before anything is sent.
 */
import { createTrackerClient, TrackerContractError } from '@skribly/core/client'
import { ISSUE_TYPES, PRIORITIES, TIME_ACTIVITIES } from '@skribly/core/contracts'
import type { Issue } from '@skribly/core/contracts'
import type { Task, TrackerOption } from '@shared/types'
import { isNetworkOff, netFetch } from '../network'
import type { Credentials, TrackerClient } from './index'
import { httpMessage, TrackerError } from './http'

interface Choice {
  id: string
  name: string
  current?: boolean
}

const option = (o: Choice): TrackerOption => ({ id: o.id, name: o.name, ...(o.current ? { current: true } : {}) })

const oneOf = <T extends string>(values: readonly T[], value: string | undefined, what: string): T | undefined => {
  if (!value) return undefined
  const known = values.find((v) => v === value)
  if (!known) throw new TrackerError(`Skribly Tracker nie zna wartości „${value}” (${what}).`)
  return known
}

const urlOf = (input: string | URL | Request): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

async function transport(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const url = urlOf(input)
  let response: Response
  try {
    response = await netFetch('trackers', url, init)
  } catch (error) {
    if (isNetworkOff(error)) throw error
    const name = error instanceof Error ? error.name : ''
    const reason =
      name === 'TimeoutError' || name === 'AbortError'
        ? 'brak odpowiedzi w 20 s'
        : error instanceof Error
          ? error.message
          : String(error)
    throw new TrackerError(`Nie udało się połączyć z ${new URL(url).host}: ${reason}`)
  }
  const text = response.status === 204 ? '' : await response.text().catch(() => '')
  if (!response.ok) throw new TrackerError(httpMessage(response.status, text, init.method || 'GET'))
  if (text.trim()) {
    try {
      JSON.parse(text)
    } catch {
      throw new TrackerError(
        `Tracker zwrócił odpowiedź, która nie jest JSON-em (HTTP ${response.status}). Sprawdź adres — może wskazuje stronę logowania zamiast API.`
      )
    }
  }
  return new Response(text || null, { status: response.status, headers: response.headers })
}

const readable = (error: unknown): unknown =>
  error instanceof TrackerContractError
    ? new TrackerError(
        `Tracker odpowiedział na ${error.operation} danymi, których Skribly Agent nie rozumie. Sprawdź adres trackera i czy Skribly Tracker jest aktualny.`
      )
    : error

const answer = <T>(pending: Promise<T>): Promise<T> =>
  pending.catch((error: unknown) => {
    throw readable(error)
  })

export function skribly({ account, secret }: Credentials): TrackerClient {
  const api = createTrackerClient({ baseUrl: account.url || 'http://localhost:8100', token: secret, fetch: transport })
  const task = (issue: Issue): Task => ({
    key: issue.key,
    trackerId: account.id,
    trackerKind: 'skribly',
    title: issue.title,
    status: issue.status.name,
    priority: issue.priority.name,
    url: issue.url,
    updated: issue.updated_at,
    assignee: issue.assignee?.name,
    labels: issue.labels,
    project: issue.project.name,
    description: issue.description,
    comments: (issue.comments ?? []).map((c) => ({ author: c.author?.name ?? '', date: c.created_at, body: c.body }))
  })
  return {
    async whoami() {
      return (await answer(api.whoami())).name
    },
    async mine() {
      return (await answer(api.mine())).data.map(task)
    },
    async get(k) {
      return task(await answer(api.getIssue(k)))
    },
    async comment(k, markdown) {
      await answer(api.comment(k, markdown))
    },
    async statuses(k) {
      return (await answer(api.statuses(k))).map(option)
    },
    async setStatus(k, statusId) {
      await answer(api.setStatus(k, statusId))
    },
    async assign(k, to) {
      await answer(api.assign(k, to))
    },
    async projects() {
      return (await answer(api.listProjects())).map((p) => ({ id: p.key, key: p.key, name: p.name }))
    },
    async createMeta(project) {
      const meta = await answer(api.createMeta(project))
      return {
        types: meta.types.map(option),
        priorities: meta.priorities.map(option),
        labels: meta.labels.map(option)
      }
    },
    async create(input) {
      const type = oneOf(ISSUE_TYPES, input.type, 'typ')
      const priority = oneOf(PRIORITIES, input.priority, 'priorytet')
      return task(
        await answer(
          api.createIssue({
            project: input.project,
            title: input.title,
            description: input.description,
            type,
            priority,
            labels: input.labels
          })
        )
      )
    },
    async logTime(k, entry) {
      const activity = oneOf(TIME_ACTIVITIES, entry.activityId, 'aktywność')
      await answer(api.logTime(k, { hours: entry.hours, comment: entry.comment, date: entry.date, activity }))
    },
    async activities() {
      return (await answer(api.activities())).map(option)
    },
    async search(query, project) {
      return (await answer(api.search(project ? { q: query, project } : { q: query }))).map(task)
    }
  }
}
