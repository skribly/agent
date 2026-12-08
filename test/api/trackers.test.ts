/*
 * Tests tracker formatting, HTTP handling, and Jira, Redmine, and GitHub adapters.
 * The tests replace fetch to verify requests, responses, mappings, and error messages.
 * Each client runs with a replaced fetch: the checks cover addresses, methods, request bodies and the response mapping.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { must } from '../helpers/must'
import type { TrackerAccount } from '@shared/types'
import { errorDetail, httpMessage, request } from '../../src/main/services/trackers/http'
import {
  gitlabDuration,
  jiraStarted,
  markdownToAdf,
  markdownToJiraWiki,
  parseRemote,
  splitRepoKey
} from '../../src/main/services/trackers/format'
import { github } from '../../src/main/services/trackers/github'
import { jira } from '../../src/main/services/trackers/jira'
import { redmine } from '../../src/main/services/trackers/redmine'

vi.mock('electron', () => import('../helpers/electron'))

interface Body {
  [key: string]: Body
}
type Call = { url: string; method: string; body?: Body; headers: Record<string, string> }
let calls: Call[] = []
let replies: Array<(call: Call) => { status?: number; body?: unknown } | undefined> = []

beforeEach(() => {
  calls = []
  replies = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const call: Call = {
      url,
      method: init.method || 'GET',
      body: init.body ? JSON.parse(String(init.body)) : undefined,
      headers: init.headers as Record<string, string>
    }
    calls.push(call)
    const reply = replies.map((r) => r(call)).find(Boolean) || { status: 200, body: {} }
    const status = reply.status ?? 200
    const text =
      reply.body === undefined ? '' : typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body)
    return new Response(status === 204 ? null : text, { status })
  })
})
afterEach(() => vi.unstubAllGlobals())

const on = (match: string | RegExp, body: unknown, status = 200, method?: string) =>
  replies.push((c) =>
    (typeof match === 'string' ? c.url.includes(match) : match.test(c.url)) && (!method || c.method === method)
      ? { status, body }
      : undefined
  )

const account = (kind: TrackerAccount['kind'], extra: Partial<TrackerAccount> = {}): TrackerAccount => ({
  id: 'a1',
  kind,
  name: kind,
  url: '',
  hasSecret: true,
  ...extra
})

describe('markdownToAdf', () => {
  it('akapity, nagłówki, listy, kod i formatowanie inline', () => {
    const doc = markdownToAdf(
      '# Tytuł\n\nTekst **gruby** i `kod` oraz [link](https://x.pl).\ndruga linia\n\n- a\n- b\n\n1. jeden\n\n```ts\nconst x = 1\n```'
    )
    expect(doc.type).toBe('doc')
    expect(doc.version).toBe(1)
    const [h, p, ul, ol, code] = must(doc.content)
    expect(h).toEqual({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Tytuł' }] })
    expect(p.type).toBe('paragraph')
    expect(p.content).toEqual([
      { type: 'text', text: 'Tekst ' },
      { type: 'text', text: 'gruby', marks: [{ type: 'strong' }] },
      { type: 'text', text: ' i ' },
      { type: 'text', text: 'kod', marks: [{ type: 'code' }] },
      { type: 'text', text: ' oraz ' },
      { type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href: 'https://x.pl' } }] },
      { type: 'text', text: '.' },
      { type: 'hardBreak' },
      { type: 'text', text: 'druga linia' }
    ])
    expect(ul.type).toBe('bulletList')
    expect(ul.content).toHaveLength(2)
    expect(must(ul.content)[0]).toEqual({
      type: 'listItem',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }]
    })
    expect(ol.type).toBe('orderedList')
    expect(code).toEqual({
      type: 'codeBlock',
      attrs: { language: 'ts' },
      content: [{ type: 'text', text: 'const x = 1' }]
    })
  })

  it('pusty tekst daje poprawny dokument z pustym akapitem', () => {
    expect(markdownToAdf('')).toEqual({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [] }] })
  })
})

describe('markdownToJiraWiki', () => {
  it('zamienia składnię Markdown na notację wiki Jira Server', () => {
    expect(markdownToJiraWiki('## Plan\n- **ważne** i `x`\n  - pod\n1. raz\n[a](https://b.pl)\n```js\nx()\n```')).toBe(
      'h2. Plan\n* *ważne* i {{x}}\n** pod\n# raz\n[a|https://b.pl]\n{code:js}\nx()\n{code}'
    )
  })
  it('kursywa *x* → _x_', () => {
    expect(markdownToJiraWiki('to *jest* test')).toBe('to _jest_ test')
  })
})

describe('pomocnicze', () => {
  it('gitlabDuration', () => {
    expect(gitlabDuration(1.5)).toBe('1h30m')
    expect(gitlabDuration(0.25)).toBe('15m')
    expect(gitlabDuration(2)).toBe('2h')
  })
  it('jiraStarted ma format wymagany przez worklog', () => {
    expect(jiraStarted('2026-10-29')).toMatch(/^2026-10-29T09:00:00\.000[+-]\d{4}$/)
  })
  it('splitRepoKey i parseRemote', () => {
    expect(splitRepoKey('org/repo#12')).toEqual({ repo: 'org/repo', number: '12' })
    expect(splitRepoKey('grupa/pod/projekt#3')).toEqual({ repo: 'grupa/pod/projekt', number: '3' })
    expect(splitRepoKey('PROJ-1')).toBeUndefined()
    expect(parseRemote('git@github.com:dawidolko/skribly.git')).toEqual({
      host: 'github.com',
      path: 'dawidolko/skribly'
    })
    expect(parseRemote('https://gitlab.firma.pl/grupa/pod/app.git')).toEqual({
      host: 'gitlab.firma.pl',
      path: 'grupa/pod/app'
    })
    expect(parseRemote('ssh://git@gitlab.com:2222/a/b.git')).toEqual({ host: 'gitlab.com', path: 'a/b' })
  })
})

describe('http', () => {
  it('204 i puste ciało → undefined', async () => {
    on('/x', undefined, 204)
    await expect(request('https://t.pl/x', { method: 'POST' })).resolves.toBeUndefined()
  })
  it('błędy po polsku z treścią odpowiedzi trackera', async () => {
    on('/x', { errors: ['Subject cannot be blank'] }, 422)
    await expect(request('https://t.pl/x', { method: 'POST' })).rejects.toThrow(/HTTP 422.*Subject cannot be blank/)
    expect(httpMessage(401, '')).toMatch(/odrzucił klucz/)
    expect(httpMessage(403, '', 'PUT')).toMatch(/Brak uprawnień do tej operacji/)
    expect(httpMessage(404, '')).toMatch(/Nie znaleziono/)
  })
  it('errorDetail rozumie formaty Jiry, GitHuba i GitLaba', () => {
    expect(errorDetail('{"errorMessages":[],"errors":{"summary":"required"}}')).toBe('summary: required')
    expect(errorDetail('{"message":"Validation Failed","errors":[{"field":"title","code":"missing"}]}')).toBe(
      'Validation Failed; title: missing'
    )
    expect(errorDetail('{"message":{"title":["can\'t be blank"]}}')).toBe("title: can't be blank")
  })
})

const jiraClient = () =>
  jira({ account: account('jira', { url: 'https://example.atlassian.net', user: 'ja@firma.pl' }), secret: 'tok' })

describe('Jira Cloud (v3, ADF)', () => {
  it('komentarz idzie jako ADF z Basic auth', async () => {
    on('/comment', { id: '1' }, 201)
    await jiraClient().comment('ABC-1', 'Hej **ty**')
    expect(calls[0].url).toBe('https://example.atlassian.net/rest/api/3/issue/ABC-1/comment')
    expect(calls[0].method).toBe('POST')
    expect(calls[0].headers.Authorization).toBe(`Basic ${Buffer.from('ja@firma.pl:tok').toString('base64')}`)
    expect(calls[0].body?.body).toEqual({
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Hej ' },
            { type: 'text', text: 'ty', marks: [{ type: 'strong' }] }
          ]
        }
      ]
    })
  })

  it('statusy to przejścia, zmiana statusu wysyła transition.id', async () => {
    on(
      '/transitions',
      {
        transitions: [
          { id: '31', name: 'Done', to: { name: 'Done' } },
          { id: '21', name: 'Start', to: { name: 'In Progress' } }
        ]
      },
      200,
      'GET'
    )
    on('/issue/ABC-1?fields=status', { fields: { status: { id: '1', name: 'To Do' } } })
    on('/transitions', undefined, 204, 'POST')
    const list = await jiraClient().statuses('ABC-1')
    expect(list).toEqual([
      { id: 'current:1', name: 'To Do', current: true },
      { id: '31', name: 'Done' },
      { id: '21', name: 'Start → In Progress' }
    ])
    await jiraClient().setStatus('ABC-1', '21')
    expect(calls.at(-1)).toMatchObject({ method: 'POST', body: { transition: { id: '21' } } })
  })

  it('przypisanie do mnie używa accountId, zdjęcie — null', async () => {
    on('/myself', { accountId: 'acc-9', displayName: 'Ja' })
    on('/assignee', undefined, 204)
    const cl = jiraClient()
    await cl.assign('ABC-1', 'me')
    expect(calls.at(-1)).toMatchObject({
      method: 'PUT',
      url: expect.stringContaining('/rest/api/3/issue/ABC-1/assignee'),
      body: { accountId: 'acc-9' }
    })
    await cl.assign('ABC-1', null)
    expect(must(calls.at(-1)).body).toEqual({ accountId: null })
  })

  it('nowe zadanie: pola z ADF, typ, priorytet i etykiety bez spacji', async () => {
    on(/\/rest\/api\/3\/issue$/, { key: 'ABC-7' }, 201)
    on('/issue/ABC-7?', {
      key: 'ABC-7',
      fields: { summary: 'Nowe', status: { name: 'To Do' }, updated: '2026-10-29T10:00:00.000+0000', labels: [] }
    })
    const t = await jiraClient().create({
      project: 'ABC',
      title: 'Nowe',
      description: 'Opis',
      type: '10001',
      priority: '3',
      labels: ['front end']
    })
    const post = must(calls.find((x) => x.method === 'POST'))
    expect(post.body?.fields).toEqual({
      project: { key: 'ABC' },
      summary: 'Nowe',
      issuetype: { id: '10001' },
      description: {
        type: 'doc',
        version: 1,
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Opis' }] }]
      },
      priority: { id: '3' },
      labels: ['front-end']
    })
    expect(t.key).toBe('ABC-7')
    expect(t.url).toBe('https://example.atlassian.net/browse/ABC-7')
  })

  it('worklog w sekundach z komentarzem ADF', async () => {
    on('/worklog', { id: '1' }, 201)
    const client = jiraClient()
    await must(client.logTime).call(client, 'ABC-1', { hours: 1.5, comment: 'Analiza', date: '2026-10-28' })
    expect(calls[0].body?.timeSpentSeconds).toBe(5400)
    expect(calls[0].body?.started).toMatch(/^2026-10-28T09:00:00\.000/)
    expect(calls[0].body?.comment.type).toBe('doc')
  })

  it('wyszukiwanie: JQL text ~ przez /search/jql i numer zadania wprost', async () => {
    on('/issue/ABC-12?', { key: 'ABC-12', fields: { summary: 'Po kluczu', updated: '' } })
    on('/search/jql', { issues: [{ key: 'ABC-3', fields: { summary: 'Tekst', updated: '' } }] })
    const r = await jiraClient().search('abc-12', 'ABC')
    expect(r.map((t) => t.key)).toEqual(['ABC-12', 'ABC-3'])
    const searchCall = must(calls.find((x) => x.url.includes('/search/jql')))
    const jql = decodeURIComponent(must(/jql=([^&]+)/.exec(searchCall.url))[1])
    expect(jql).toBe('project = "ABC" AND text ~ "abc-12" ORDER BY updated DESC')
  })
})

describe('Jira Server (v2, wiki)', () => {
  it('komentarz jako tekst wiki z Bearer, przypisanie po nazwie', async () => {
    const c = jira({ account: account('jira', { url: 'https://jira.firma.pl' }), secret: 'pat' })
    on('/comment', { id: '1' }, 201)
    on('/myself', { name: 'jkowal', displayName: 'Jan' })
    on('/assignee', undefined, 204)
    await c.comment('X-1', '**ważne**')
    expect(calls[0]).toMatchObject({
      url: 'https://jira.firma.pl/rest/api/2/issue/X-1/comment',
      body: { body: '*ważne*' }
    })
    expect(calls[0].headers.Authorization).toBe('Bearer pat')
    await c.assign('X-1', 'me')
    expect(must(calls.at(-1)).body).toEqual({ name: 'jkowal' })
  })
})

const redmineClient = () =>
  redmine({ account: account('redmine', { url: 'https://redmine.firma.pl/' }), secret: 'key' })

describe('Redmine', () => {
  it('komentarz i status przez PUT issue z kluczem w nagłówku', async () => {
    on('/issues/42.json', undefined, 204, 'PUT')
    await redmineClient().comment('#42', 'Notatka')
    expect(calls[0]).toMatchObject({
      url: 'https://redmine.firma.pl/issues/42.json',
      method: 'PUT',
      body: { issue: { notes: 'Notatka' } }
    })
    expect(calls[0].headers['X-Redmine-API-Key']).toBe('key')
    await redmineClient().setStatus('42', '5')
    expect(must(calls.at(-1)).body).toEqual({ issue: { status_id: 5 } })
  })

  it('statusy z allowed_statuses, a bez nich — z issue_statuses', async () => {
    on('include=allowed_statuses', {
      issue: {
        id: 42,
        status: { id: 2, name: 'W toku' },
        allowed_statuses: [
          { id: 2, name: 'W toku' },
          { id: 3, name: 'Rozwiązany' }
        ]
      }
    })
    expect(await redmineClient().statuses('42')).toEqual([
      { id: '2', name: 'W toku', current: true },
      { id: '3', name: 'Rozwiązany', current: false }
    ])
    replies = []
    on('include=allowed_statuses', { issue: { id: 42, status: { id: 1, name: 'Nowy' } } })
    on('/issue_statuses.json', {
      issue_statuses: [
        { id: 1, name: 'Nowy' },
        { id: 5, name: 'Zamknięty' }
      ]
    })
    expect((await redmineClient().statuses('42')).map((s) => s.name)).toEqual(['Nowy', 'Zamknięty'])
  })

  it('przypisanie do mnie i zdjęcie przypisania', async () => {
    on('/users/current.json', { user: { id: 7, firstname: 'Jan', lastname: 'Kowal' } })
    on('/issues/42.json', undefined, 204, 'PUT')
    const cl = redmineClient()
    await cl.assign('42', 'me')
    expect(must(calls.at(-1)).body).toEqual({ issue: { assigned_to_id: 7 } })
    await cl.assign('42', null)
    expect(must(calls.at(-1)).body).toEqual({ issue: { assigned_to_id: '' } })
  })

  it('nowe zadanie i czas pracy', async () => {
    on(
      '/issues.json',
      {
        issue: {
          id: 100,
          subject: 'Nowe',
          status: { name: 'Nowy' },
          updated_on: '2026-10-29T10:00:00Z',
          project: { name: 'Tablica' }
        }
      },
      201
    )
    on('/time_entries.json', { time_entry: { id: 1 } }, 201)
    const t = await redmineClient().create({
      project: '3',
      title: 'Nowe',
      description: 'Opis',
      type: '2',
      priority: '4'
    })
    expect(calls[0].body).toEqual({
      issue: { project_id: 3, subject: 'Nowe', description: 'Opis', tracker_id: 2, priority_id: 4 }
    })
    expect(t).toMatchObject({ key: '100', url: 'https://redmine.firma.pl/issues/100', project: 'Tablica' })
    const client = redmineClient()
    await must(client.logTime).call(client, '100', {
      hours: 2,
      comment: 'Wdrożenie',
      date: '2026-10-29',
      activityId: '9'
    })
    expect(must(calls.at(-1)).body).toEqual({
      time_entry: { issue_id: 100, hours: 2, comments: 'Wdrożenie', spent_on: '2026-10-29', activity_id: 9 }
    })
  })

  it('wyszukiwanie po tytule filtrem ~ we wszystkich statusach', async () => {
    on('/issues.json?', { issues: [{ id: 5, subject: 'Ulubione', status: { name: 'Nowy' }, updated_on: '' }] })
    const r = await redmineClient().search('ulubione', 'tablica')
    expect(r[0].key).toBe('5')
    const params = new URL(calls[0].url).searchParams
    expect(params.getAll('f[]')).toEqual(['status_id', 'subject'])
    expect(params.get('op[subject]')).toBe('~')
    expect(params.get('v[subject][]')).toBe('ulubione')
    expect(params.get('op[status_id]')).toBe('*')
    expect(params.get('project_id')).toBe('tablica')
  })
})

const githubClient = (extra: Partial<TrackerAccount> = {}) =>
  github({ account: account('github', extra), secret: 'ghp' })

describe('GitHub', () => {
  it('komentarz, zamknięcie z powodem i ponowne otwarcie', async () => {
    on('/comments', { id: 1 }, 201)
    on('/repos/o/r/issues/5', { number: 5 }, 200, 'PATCH')
    await githubClient().comment('o/r#5', 'Gotowe')
    expect(calls[0]).toMatchObject({
      url: 'https://api.github.com/repos/o/r/issues/5/comments',
      method: 'POST',
      body: { body: 'Gotowe' }
    })
    await githubClient().setStatus('o/r#5', 'closed:not_planned')
    expect(must(calls.at(-1)).body).toEqual({ state: 'closed', state_reason: 'not_planned' })
    await githubClient().setStatus('o/r#5', 'open')
    expect(must(calls.at(-1)).body).toEqual({ state: 'open' })
  })

  it('statusy z bieżącym oznaczonym', async () => {
    on('/repos/o/r/issues/5', { state: 'closed', state_reason: 'completed' })
    expect((await githubClient().statuses('o/r#5')).find((s) => s.current)?.id).toBe('closed:completed')
  })

  it('przypisanie do mnie przez /assignees, zdjęcie przez PATCH assignees: []', async () => {
    on('/user', { login: 'dawid' })
    on('/assignees', { number: 5 }, 201)
    on('/repos/o/r/issues/5', { number: 5 }, 200, 'PATCH')
    await githubClient().assign('o/r#5', 'me')
    expect(calls.at(-1)).toMatchObject({
      url: 'https://api.github.com/repos/o/r/issues/5/assignees',
      body: { assignees: ['dawid'] }
    })
    await githubClient().assign('o/r#5', null)
    expect(calls.at(-1)).toMatchObject({ method: 'PATCH', body: { assignees: [] } })
  })

  it('nowe zadanie z etykietami i mapowanie odpowiedzi', async () => {
    on(
      '/repos/o/r/issues',
      {
        number: 9,
        title: 'T',
        state: 'open',
        html_url: 'https://github.com/o/r/issues/9',
        url: 'https://api.github.com/repos/o/r/issues/9',
        updated_at: '',
        labels: [{ name: 'bug' }]
      },
      201
    )
    const t = await githubClient().create({ project: 'o/r', title: 'T', description: 'D', labels: ['bug'] })
    expect(calls[0].body).toEqual({ title: 'T', body: 'D', labels: ['bug'] })
    expect(t).toMatchObject({ key: 'o/r#9', status: 'Otwarte', labels: ['bug'], project: 'o/r' })
  })

  it('wyszukiwanie zawężone do repozytoriów z ograniczenia konta, bez PR-ów', async () => {
    on('/search/issues', {
      items: [
        { number: 1, title: 'A', state: 'open', url: 'https://api.github.com/repos/o/r/issues/1', updated_at: '' },
        { number: 2, title: 'PR', pull_request: {}, url: 'https://api.github.com/repos/o/r/issues/2' }
      ]
    })
    const r = await githubClient({ scope: ['o/r', 'firma'] }).search('logowanie')
    expect(r.map((t) => t.key)).toEqual(['o/r#1'])
    expect(decodeURIComponent(must(new URL(calls[0].url).searchParams.get('q')))).toBe(
      'logowanie is:issue repo:o/r org:firma'
    )
  })

  it('lista „moich” uwzględnia ograniczenie do repozytoriów', async () => {
    on('/issues?filter=assigned', [
      { number: 1, title: 'A', state: 'open', repository: { full_name: 'o/r' }, updated_at: '' },
      { number: 2, title: 'B', state: 'open', repository: { full_name: 'inne/x' }, updated_at: '' }
    ])
    expect((await githubClient({ scope: ['o/r'] }).mine()).map((t) => t.key)).toEqual(['o/r#1'])
  })
})

describe('mine(since): only what changed since the last check', () => {
  const since = '2026-01-01T11:59:00.000Z'
  it('GitHub asks with since, Redmine with updated_on, and neither without a time', async () => {
    on('/issues.json', { issues: [] })
    on('/issues', [])
    await github({ account: account('github', { url: 'https://api.github.com' }), secret: 't' }).mine(since)
    expect(calls[0].url).toContain('&since=2026-01-01T11%3A59%3A00.000Z')
    await github({ account: account('github', { url: 'https://api.github.com' }), secret: 't' }).mine()
    expect(calls[1].url).not.toContain('since')
    await redmineClient().mine(since)
    expect(calls[2].url).toContain('&updated_on=%3E%3D2026-01-01T11%3A59%3A00Z')
    await redmineClient().mine()
    expect(calls[3].url).not.toContain('&updated_on')
  })
  it('Jira narrows the JQL with a relative time and keeps it plain without one', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-01-01T12:00:00Z'))
    on('/search', { issues: [] })
    const c = jira({ account: account('jira', { url: 'https://jira.firma.pl', user: '' }), secret: 'pat' })
    await c.mine(since)
    await c.mine()
    vi.useRealTimers()
    expect(decodeURIComponent(calls[0].url)).toContain('AND updated >= "-2m"')
    expect(decodeURIComponent(calls[1].url)).not.toContain('updated >=')
  })
})
