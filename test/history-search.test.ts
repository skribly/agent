/*
 * Tests of the search in the messages of past sessions: what counts as a message, words spread over a session, phrases,
 * escaped and huge lines, the limits on bytes and time, a stopped search, the consent and the filters that choose the
 * files, the cut part of a message with its keys masked, and the order of the sessions found only by their messages.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() }, BrowserWindow: vi.fn<() => void>(), dialog: {} }))
vi.mock('../src/main/services/projects', () => ({ listProjects: () => [] }))
vi.mock('../src/main/services/pty', () => ({ createTerminal: async () => ({}) }))

import { searchFiles, type SearchFile } from '../src/main/services/history-search'
import { historySearch, searchTargets } from '../src/main/services/session-history'
import { filterSessions, type HistoryFilter } from '../src/shared/history'
import { SEARCH_QUERY_MAX, messageOnly, searchTerms, snippetOf } from '../src/shared/history-search'
import type { HistoryMatch, HistorySession } from '../src/shared/types'

const j = (o: unknown): string => JSON.stringify(o)
const mine = (text: string): string => j({ type: 'user', message: { content: text } })
const theirs = (text: string): string => j({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
let dir: string

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-search-'))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const put = (name: string, lines: string[], agent: SearchFile['agent'] = 'claude'): SearchFile => {
  const file = path.join(dir, `${name}.jsonl`)
  fs.writeFileSync(file, lines.map((l) => `${l}\n`).join(''))
  return { key: `${agent}:${name}`, agent, file }
}
const search = (targets: SearchFile[], query: string, limits = {}) => searchFiles(targets, searchTerms(query), limits)
const line = (m: HistoryMatch): string => m.before + m.hit + m.after

const session = (key: string, over: Partial<HistorySession> = {}): HistorySession => ({
  key,
  agent: 'claude',
  id: key,
  cwd: '/work/app',
  exists: true,
  project: '/work/app',
  projectName: 'app',
  branch: 'main',
  startedAt: 0,
  endedAt: 1,
  title: 'Fix the login',
  resume: true,
  ...over
})

describe('reading the messages', () => {
  it('finds a word in a message of the person or the agent and says whose it was', async () => {
    const files = [
      put('a', [mine('Fix the login'), theirs('The cookie had the wrong path.')]),
      put('b', [mine('Rotate the COOKIE secret'), theirs('Done.')]),
      put('c', [mine('Write the docs')])
    ]
    const result = await search(files, 'cookie')
    expect(result.matches.map((m) => [m.key, m.role, m.hit])).toEqual([
      ['claude:a', 'agent', 'cookie'],
      ['claude:b', 'user', 'COOKIE']
    ])
    expect(line(result.matches[0])).toBe('The cookie had the wrong path.')
    expect(result).toMatchObject({ searched: 3, total: 3 })
  })

  it('reads Codex and Copilot CLI sessions too', async () => {
    const codex = put(
      'x',
      [
        j({
          type: 'response_item',
          payload: {
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: 'A race in the queue' }]
          }
        })
      ],
      'codex'
    )
    const copilot = put('y', [j({ type: 'user.message', data: { content: 'Where is the race?' } })], 'copilot')
    expect((await search([codex, copilot], 'race')).matches.map((m) => m.key)).toEqual(['codex:x', 'copilot:y'])
  })

  it('leaves out tool calls, their output, meta lines, sub agents and text the agent put in front', async () => {
    const file = put('a', [
      mine('<system>cookie</system>'),
      j({ type: 'user', isMeta: true, message: { content: 'cookie' } }),
      j({ type: 'user', message: { content: [{ type: 'tool_result', content: 'cookie' }] } }),
      j({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'cookie' } }] }
      }),
      j({ type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'cookie' }] } }),
      '{"type":"user","message":{"content":"cookie'
    ])
    expect(await search([file], 'cookie')).toEqual({ matches: [], searched: 1, total: 1 })
  })

  it('collects words from different messages and shows the message that holds the most of them', async () => {
    const file = put('a', [mine('the queue'), theirs('a queue with a retry limit'), mine('and the timeout')])
    const [match] = (await search([file], 'queue retry timeout missing')).matches
    expect(match.terms.toSorted()).toEqual(['queue', 'retry', 'timeout'])
    expect(line(match)).toBe('a queue with a retry limit')
  })

  it('finds a phrase that a line break splits, and does not find its words apart', async () => {
    const files = [put('a', [mine('raise the retry\n  limit')]), put('b', [mine('retry without a limit')])]
    const { matches } = await search(files, '"retry limit"')
    expect(matches.map((m) => [m.key, m.hit])).toEqual([['claude:a', 'retry limit']])
  })

  it('finds text that the file stores escaped', async () => {
    const file = put('a', [
      '{"type":"user","message":{"content":"za\\u017c\\u00f3\\u0142\\u0107 the src\\/app folder"}}',
      mine('open "C:\\temp\\log"')
    ])
    expect((await search([file], 'zażółć')).matches).toHaveLength(1)
    expect((await search([file], 'src/app')).matches).toHaveLength(1)
    expect((await search([file], 'C:\\temp')).matches).toHaveLength(1)
  })

  it('skips a line that is too long and goes on with the next one', async () => {
    const file = put('a', [mine(`cookie ${'x'.repeat(3000)}`), mine('short queue')])
    expect((await search([file], 'cookie', { lineBytes: 1000 })).matches).toEqual([])
    expect((await search([file], 'queue', { lineBytes: 1000 })).matches).toHaveLength(1)
  })

  it('reads lines that cross the borders of the read chunks', async () => {
    const lines = Array.from({ length: 40 }, (_, i) => mine(`${'ł'.repeat(30_000)} number${i}x`))
    const file = put('a', lines)
    const queries = [0, 9, 17, 25, 39].map((i) => `number${i}x`)
    const found = await Promise.all(queries.map(async (q) => (await search([file], q)).matches[0]?.hit))
    expect(found).toEqual(queries)
  })
})

describe('limits', () => {
  it('reads only the end of a big file, without its first cut line', async () => {
    const file = put('a', [mine('the oldest cookie'), mine('middle '.repeat(20)), mine('the newest queue')])
    const limits = { fileBytes: 150 }
    expect((await search([file], 'cookie', limits)).matches).toEqual([])
    expect((await search([file], 'queue', limits)).matches).toHaveLength(1)
  })

  it('stops at the total of bytes and says how many sessions it got through', async () => {
    const files = ['a', 'b', 'c'].map((n) => put(n, [mine(`cookie ${n}`)]))
    const size = fs.statSync(files[0].file).size
    const result = await search(files, 'cookie', { totalBytes: size * 2 })
    expect(result.matches.map((m) => m.key)).toEqual(['claude:a', 'claude:b'])
    expect(result).toMatchObject({ searched: 2, total: 3 })
  })

  it('stops when the time is over or the search is no longer wanted', async () => {
    const files = [put('a', [mine('cookie')])]
    expect(await search(files, 'cookie', { timeMs: -1 })).toEqual({ matches: [], searched: 0, total: 1 })
    expect(await search(files, 'cookie', { signal: AbortSignal.abort() })).toMatchObject({ matches: [], searched: 0 })
  })

  it('goes on after a file that is gone', async () => {
    const gone = { key: 'claude:gone', agent: 'claude' as const, file: path.join(dir, 'gone.jsonl') }
    const result = await search([gone, put('a', [mine('cookie')])], 'cookie')
    expect(result.matches.map((m) => m.key)).toEqual(['claude:a'])
    expect(result).toMatchObject({ searched: 2, total: 2 })
  })
})

const listed = [session('claude:a'), session('codex:b', { agent: 'codex', project: '/work/other' })]
const files = new Map([
  ['claude:a', '/a'],
  ['codex:b', '/b']
])
const all: HistoryFilter = { query: 'cookie', agent: 'all', project: '' }
const targets = (consent: Record<string, boolean>, filter = all): string[] =>
  searchTargets(listed, files, filter, consent).map((t) => t.key)
const found = (key: string, terms: string[]): [string, HistoryMatch] => [
  key,
  { key, terms, role: 'user', before: '', hit: '', after: '' }
]

describe('what is searched', () => {
  it('takes only agents with consent at the time of the search', () => {
    expect(targets({ claude: true, codex: true })).toEqual(['claude:a', 'codex:b'])
    expect(targets({ claude: true, codex: false })).toEqual(['claude:a'])
    expect(targets({})).toEqual([])
  })

  it('keeps to the chosen agent and project', () => {
    const consent = { claude: true, codex: true }
    expect(targets(consent, { ...all, agent: 'codex' })).toEqual(['codex:b'])
    expect(targets(consent, { ...all, project: '/work/app' })).toEqual(['claude:a'])
  })

  it('finds nothing for an empty, one-letter or wrong query', async () => {
    const nothing = { matches: [], searched: 0, total: 0 }
    expect(await historySearch({ ...all, query: ' ' })).toEqual(nothing)
    expect(await historySearch({ ...all, query: 'a b' })).toEqual(nothing)
    expect(await historySearch(null as unknown as HistoryFilter)).toEqual(nothing)
    expect(await historySearch({ ...all, query: 7 as unknown as string })).toEqual(nothing)
    expect(searchTerms('x'.repeat(SEARCH_QUERY_MAX + 50))).toEqual(['x'.repeat(SEARCH_QUERY_MAX)])
  })
})

describe('the part of a message', () => {
  it('is one line around the hit, cut on both sides', () => {
    const { before, hit, after } = snippetOf(`${'one '.repeat(100)}\n\tcookie\n${'two '.repeat(100)}`, ['cookie'])
    expect(before.startsWith('…')).toBe(true)
    expect(after.endsWith('…')).toBe(true)
    expect(hit).toBe('cookie')
    expect((before + hit + after).length).toBeLessThan(210)
    expect(before + hit + after).not.toMatch(/[\n\t]/)
  })

  it('masks keys, also when the search was for the key', () => {
    const key = ['ghp', 'A1b2C3d4'.repeat(5)].join('_')
    const near = snippetOf(`the token ${key} is old`, ['token'])
    expect(near.hit).toBe('token')
    expect(near.after).not.toContain(key.slice(4, 12))
    const exact = snippetOf(`the token ${key} is old`, [key.toLowerCase()])
    expect(exact.before + exact.hit + exact.after).not.toContain(key.slice(4, 12))
  })

  it('drops direction marks and keeps whole characters', () => {
    const { before, hit, after } = snippetOf(`${'😀'.repeat(80)}\u202ecookie`, ['cookie'])
    expect(hit).toBe('cookie')
    expect(before + hit + after).not.toContain('\u202e')
    expect(before).toMatch(/^…(?:😀)+$/u)
  })

  it('finds the hit deep in a very long message', () => {
    expect(snippetOf(`${'word '.repeat(60_000)}retry\nlimit`, ['retry limit']).hit).toBe('retry limit')
  })
})

describe('sessions found only by their messages', () => {
  const sessions = [
    session('a', { endedAt: 1 }),
    session('b', { endedAt: 3, title: 'Cookie path' }),
    session('c', { endedAt: 2 })
  ]
  const filter: HistoryFilter = { query: 'cookie', agent: 'all', project: '' }

  it('are newest first and leave out what the plain search already lists', () => {
    const matches = new Map([found('a', ['cookie']), found('b', ['cookie']), found('c', ['cookie'])])
    expect(filterSessions(sessions, filter).map((s) => s.key)).toEqual(['b'])
    expect(messageOnly(sessions, filter, matches).map((s) => s.key)).toEqual(['c', 'a'])
  })

  it('need every word, in the row or in the messages', () => {
    const matches = new Map([found('a', ['cookie']), found('c', ['queue'])])
    const query = 'login cookie'
    expect(messageOnly(sessions, { ...filter, query }, matches).map((s) => s.key)).toEqual(['a'])
    expect(messageOnly(sessions, { ...filter, query: '' }, matches)).toEqual([])
  })

  it('keep to the agent and project filter', () => {
    const matches = new Map([found('a', ['cookie'])])
    expect(messageOnly(sessions, { ...filter, agent: 'codex' }, matches)).toEqual([])
    expect(messageOnly(sessions, { ...filter, project: '/else' }, matches)).toEqual([])
  })
})
