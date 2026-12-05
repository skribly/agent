/*
 * Runs core's shared Tracker samples (test/fixtures/core, copied from skribly/core with their commit noted there)
 * against the Skribly tracker adapter built on @skribly/core/client. fetch is replaced, so each test checks the
 * request the adapter sends, the Task or TrackerOption it makes of the typed answer, and that every failure, a
 * malformed answer among them, ends in a TrackerError with the text a person sees, never the token.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TrackerAccount } from '@shared/types'
import { TrackerError } from '../../src/main/services/trackers/http'
import { skribly } from '../../src/main/services/trackers/skribly'
import { NetworkOffError, registerNetworkSwitch } from '../../src/main/services/network'
import { comment, fullIssue, issue, issuePage } from '../fixtures/core/issue'
import { activity, entry, me, meta, project, transition } from '../fixtures/core/samples'

type Call = { url: string; method: string; body?: unknown; headers: Headers }
type Reply = { status?: number; body?: unknown } | Error

let calls: Call[] = []
let reply: Reply = { body: {} }

const account: TrackerAccount = {
  id: 'acc-1',
  kind: 'skribly',
  name: 'Skribly',
  url: 'http://localhost:8100',
  hasSecret: true
}
const TOKEN = 'secret-token-1234'
const adapter = () => skribly({ account, secret: TOKEN })
const answer = (body: unknown, status = 200) => {
  reply = { body, status }
}

beforeEach(() => {
  calls = []
  reply = { body: {} }
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    calls.push({
      url: String(input),
      method: init.method || 'GET',
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      headers: new Headers(init.headers)
    })
    if (reply instanceof Error) throw reply
    const status = reply.status ?? 200
    const text =
      reply.body === undefined ? '' : typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body)
    return new Response(status === 204 ? null : text, { status })
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  registerNetworkSwitch(() => false)
})

const only = () => {
  expect(calls).toHaveLength(1)
  const [call] = calls
  return call
}

const expectedTask = {
  key: 'AGENT-1',
  trackerId: 'acc-1',
  trackerKind: 'skribly',
  title: 'Skribly Tracker as the default tracker',
  status: 'In progress',
  priority: 'Urgent',
  url: 'http://localhost:8100/issues/AGENT-1',
  updated: '2026-10-29T20:10:36+01:00',
  assignee: 'Ada',
  labels: ['trackers'],
  project: 'Skribly Agent',
  description: 'Add a `skribly` TrackerClient',
  comments: []
}

describe('Skribly tracker adapter on core samples', () => {
  it('whoami sends the Bearer token and returns the name', async () => {
    answer({ data: me })
    expect(await adapter().whoami()).toBe('Ada')
    const call = only()
    expect(call.url).toBe('http://localhost:8100/api/v1/me')
    expect(call.headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
    expect(call.headers.get('accept')).toBe('application/json')
  })

  it('mine reads the open issues assigned to me from the issue page', async () => {
    answer(issuePage)
    expect(await adapter().mine()).toEqual([expectedTask])
    const url = new URL(only().url)
    expect(url.pathname).toBe('/api/v1/issues')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      assignee: 'me',
      status: 'open',
      sort: '-updated',
      per_page: '100'
    })
  })

  it('get maps the full issue with its comments', async () => {
    answer({ data: fullIssue })
    expect(await adapter().get(' AGENT-1 ')).toEqual({
      ...expectedTask,
      comments: [{ author: 'Skribly Agent', date: '2026-10-03T09:12:00+01:00', body: 'Started on the adapter.' }]
    })
    expect(only().url).toBe('http://localhost:8100/api/v1/issues/AGENT-1')
  })

  it('get keeps an issue without assignee and a comment without author', async () => {
    answer({ data: { ...fullIssue, assignee: null, comments: [{ ...comment, author: null }] } })
    const task = await adapter().get('AGENT-1')
    expect(task.assignee).toBeUndefined()
    expect(task.comments).toEqual([{ author: '', date: comment.created_at, body: comment.body }])
  })

  it('comment posts the Markdown body', async () => {
    answer({ data: comment }, 201)
    await adapter().comment('AGENT-1', 'Started on the adapter.')
    expect(only()).toMatchObject({
      method: 'POST',
      url: 'http://localhost:8100/api/v1/issues/AGENT-1/comments',
      body: { body: 'Started on the adapter.' }
    })
  })

  it('statuses lists the transitions with the current one marked', async () => {
    answer({ data: [transition, { ...transition, id: '2', name: 'Done', category: 'done', current: false }] })
    expect(await adapter().statuses('AGENT-1')).toEqual([
      { id: '1', name: 'To do', current: true },
      { id: '2', name: 'Done' }
    ])
    expect(only().url).toBe('http://localhost:8100/api/v1/issues/AGENT-1/transitions')
  })

  it('setStatus posts the status id', async () => {
    answer({ data: issue })
    await adapter().setStatus('AGENT-1', '2')
    expect(only()).toMatchObject({ method: 'POST', body: { status: '2' } })
  })

  it('assign posts me, a person or null', async () => {
    answer({ data: issue })
    await adapter().assign('AGENT-1', 'me')
    await adapter().assign('AGENT-1', null)
    expect(calls.map((c) => [c.method, new URL(c.url).pathname, c.body])).toEqual([
      ['POST', '/api/v1/issues/AGENT-1/assign', { assignee: 'me' }],
      ['POST', '/api/v1/issues/AGENT-1/assign', { assignee: null }]
    ])
  })

  it('projects use the project key as the id', async () => {
    answer({ data: [project] })
    expect(await adapter().projects()).toEqual([{ id: 'WEB', key: 'WEB', name: 'WEB' }])
  })

  it('createMeta maps types, priorities and labels', async () => {
    answer({ data: meta })
    expect(await adapter().createMeta('WEB')).toEqual({ types: [], priorities: [], labels: [] })
    expect(only().url).toBe('http://localhost:8100/api/v1/projects/WEB/meta')
    answer({
      data: {
        ...meta,
        types: [issue.type],
        priorities: [{ ...issue.priority, current: true }],
        labels: [{ id: 'trackers', name: 'trackers' }]
      }
    })
    expect(await adapter().createMeta('AGENT')).toEqual({
      types: [{ id: 'feature', name: 'Feature' }],
      priorities: [{ id: 'urgent', name: 'Urgent', current: true }],
      labels: [{ id: 'trackers', name: 'trackers' }]
    })
  })

  it('create posts the issue and maps the answer', async () => {
    answer({ data: issue }, 201)
    const task = await adapter().create({
      project: 'AGENT',
      title: 'Skribly Tracker as the default tracker',
      description: 'Add a `skribly` TrackerClient',
      type: 'feature',
      priority: 'urgent',
      labels: ['trackers']
    })
    expect(task).toEqual(expectedTask)
    expect(only()).toMatchObject({
      method: 'POST',
      url: 'http://localhost:8100/api/v1/issues',
      body: {
        project: 'AGENT',
        title: 'Skribly Tracker as the default tracker',
        description: 'Add a `skribly` TrackerClient',
        type: 'feature',
        priority: 'urgent',
        labels: ['trackers']
      }
    })
  })

  it('create refuses a type the contract does not know before sending anything', async () => {
    await expect(adapter().create({ project: 'AGENT', title: 'X', type: 'epic' })).rejects.toThrow(TrackerError)
    expect(calls).toEqual([])
  })

  it('logTime posts hours, comment, date and activity as today', async () => {
    answer({ data: entry }, 201)
    await adapter().logTime?.('WEB-1', { hours: 1.5, comment: 'Fix', date: '2026-10-20', activityId: 'review' })
    expect(only()).toMatchObject({
      method: 'POST',
      url: 'http://localhost:8100/api/v1/issues/WEB-1/time-entries',
      body: { hours: 1.5, comment: 'Fix', date: '2026-10-20', activity: 'review' }
    })
  })

  it('activities lists the time activities', async () => {
    answer({ data: [activity] })
    expect(await adapter().activities?.()).toEqual([{ id: 'development', name: 'Development', current: true }])
    expect(only().url).toBe('http://localhost:8100/api/v1/time-activities')
  })

  it('search sends the query and the project', async () => {
    answer({ data: [issue] })
    expect(await adapter().search('login', 'AGENT')).toEqual([expectedTask])
    const url = new URL(only().url)
    expect(url.pathname).toBe('/api/v1/search')
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'login', project: 'AGENT' })
  })

  it('a base URL that already ends in /api/v1 is not doubled', async () => {
    answer({ data: me })
    await skribly({ account: { ...account, url: 'http://localhost:8100/api/v1/' }, secret: TOKEN }).whoami()
    expect(only().url).toBe('http://localhost:8100/api/v1/me')
  })
})

const failure = async (run: () => Promise<unknown>): Promise<TrackerError> => {
  const error = await run().then(
    () => undefined,
    (reason: unknown) => reason
  )
  expect(error).toBeInstanceOf(TrackerError)
  expect(String((error as Error).message)).not.toContain(TOKEN)
  return error as TrackerError
}

describe('Skribly tracker adapter errors', () => {
  it('a malformed answer ends in the user-facing error, not a contract error', async () => {
    answer({ data: { ...issue, key: 12 } })
    const error = await failure(() => adapter().get('WEB-1'))
    expect(error.message).toBe(
      'Tracker odpowiedział na GET /issues/WEB-1 danymi, których Skribly Agent nie rozumie. Sprawdź adres trackera i czy Skribly Tracker jest aktualny.'
    )
  })

  it('an answer without the data envelope is malformed too', async () => {
    answer(me)
    expect((await failure(() => adapter().whoami())).message).toContain('GET /me')
  })

  it('an HTML page answered with 200 keeps the message of today', async () => {
    answer('<html>Login</html>')
    expect((await failure(() => adapter().whoami())).message).toBe(
      'Tracker zwrócił odpowiedź, która nie jest JSON-em (HTTP 200). Sprawdź adres — może wskazuje stronę logowania zamiast API.'
    )
  })

  it('an HTTP error keeps the message of the other trackers', async () => {
    answer({ message: 'No such issue.' }, 404)
    expect((await failure(() => adapter().get('WEB-99'))).message).toBe(
      'Nie znaleziono (HTTP 404). Sprawdź adres trackera, numer zadania i czy masz dostęp do projektu. Odpowiedź trackera: No such issue.'
    )
  })

  it('a refused token says so', async () => {
    answer({ message: 'Unauthenticated.' }, 401)
    expect((await failure(() => adapter().whoami())).message).toMatch(/^Tracker odrzucił klucz \(HTTP 401\)/)
  })

  it('a write refused for missing rights names the write', async () => {
    answer({ message: 'Forbidden.' }, 403)
    expect((await failure(() => adapter().comment('WEB-1', 'x'))).message).toMatch(
      /^Brak uprawnień do tej operacji \(HTTP 403\)/
    )
  })

  it('a connection failure names the host', async () => {
    reply = new TypeError('fetch failed')
    expect((await failure(() => adapter().whoami())).message).toBe(
      'Nie udało się połączyć z localhost:8100: fetch failed'
    )
  })

  it('a timeout says that no answer came', async () => {
    reply = new DOMException('The operation timed out.', 'TimeoutError')
    expect((await failure(() => adapter().whoami())).message).toBe(
      'Nie udało się połączyć z localhost:8100: brak odpowiedzi w 20 s'
    )
  })

  it('the offline switch stops a remote tracker before anything is sent', async () => {
    registerNetworkSwitch(() => true)
    const remote = skribly({ account: { ...account, url: 'https://tracker.example.com' }, secret: TOKEN })
    await expect(remote.whoami()).rejects.toBeInstanceOf(NetworkOffError)
    expect(calls).toEqual([])
  })
})
