/*
 * Tests for the session history on a made-up home folder: the session layout of Claude Code, Codex and Copilot CLI,
 * a broken file, a huge file (only the head is read), a folder that no longer exists, a sub agent file that is not a
 * session, the age window, token numbers from the usage reader, and the checks that keep text from a session file
 * off a command line.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() }, BrowserWindow: vi.fn<() => void>(), dialog: {} }))
vi.mock('../src/main/services/projects', () => ({ listProjects: () => [] }))
vi.mock('../src/main/services/pty', () => ({ createTerminal: async () => ({}) }))

import {
  HEAD_BYTES,
  WINDOW_DAYS,
  listSessions,
  resumeRequest,
  type HistoryRoots
} from '../src/main/services/session-history'
import { UsageIndex } from '../src/main/services/usage'
import { agentSpec } from '../src/main/services/agents'
import { cleanTitle, filterSessions, isSessionId, queryTerms } from '@shared/history'

const NOW = Date.parse('2026-11-11T12:00:00Z')
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'
const D = '44444444-4444-4444-8444-444444444444'
let home: string
let work: string
let roots: HistoryRoots

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-history-'))
  work = path.join(home, 'work', 'app')
  fs.mkdirSync(work, { recursive: true })
  roots = {
    claude: [path.join(home, '.claude', 'projects')],
    codex: [path.join(home, '.codex', 'sessions')],
    copilot: [path.join(home, '.copilot', 'session-state')]
  }
})
afterEach(() => fs.rmSync(home, { recursive: true, force: true }))

const put = (file: string, lines: unknown[], at = NOW - 3600_000): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l)) + '\n').join(''))
  fs.utimesSync(file, new Date(at), new Date(at))
}
const claudeFile = (id: string, dir = '-work-app') => path.join(roots.claude[0], dir, `${id}.jsonl`)
const codexFile = (id: string) =>
  path.join(roots.codex[0], '2026', '11', '10', `rollout-2026-11-10T09-00-00-${id}.jsonl`)
const copilotFile = (id: string) => path.join(roots.copilot[0], id, 'events.jsonl')

const claudeLines = (cwd: string, text: unknown = 'Fix the login test') => [
  { type: 'permission-mode', permissionMode: 'default', sessionId: A },
  {
    type: 'user',
    isMeta: true,
    message: { role: 'user', content: '<command-name>/clear</command-name>' },
    cwd,
    timestamp: '2026-11-11T09:00:00Z'
  },
  {
    type: 'user',
    message: { role: 'user', content: text },
    cwd,
    gitBranch: 'feat/login',
    sessionId: A,
    timestamp: '2026-11-11T09:01:00Z'
  }
]

describe('listing', () => {
  it('reads Claude, Codex and Copilot sessions with folder, branch, times and first line', () => {
    put(claudeFile(A), claudeLines(work, [{ type: 'text', text: 'Fix the login test\nmore detail' }]))
    put(codexFile(B), [
      {
        type: 'session_meta',
        payload: { id: B, cwd: work, timestamp: '2026-11-10T09:00:00Z', git: { branch: 'main' } }
      },
      {
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: '<environment_context>x</environment_context>' }]
        }
      },
      {
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Add a retry to the sync job' }]
        }
      }
    ])
    put(copilotFile(C), [
      {
        type: 'session.start',
        data: { sessionId: C, startTime: '2026-11-09T08:00:00Z', context: { cwd: work, branch: 'dev' } }
      },
      { type: 'instruction.update', data: { content: 'x'.repeat(5000) } },
      { type: 'user.message', data: { content: 'Explain the build' } }
    ])
    const { sessions, unread, truncated } = listSessions({ roots, now: NOW })
    expect(truncated).toBe(false)
    const by = Object.fromEntries(sessions.map((s) => [s.agent, s]))
    expect(by.claude).toMatchObject({
      id: A,
      cwd: work,
      exists: true,
      branch: 'feat/login',
      title: 'Fix the login test',
      resume: true
    })
    expect(by.claude.startedAt).toBe(Date.parse('2026-11-11T09:00:00Z'))
    expect(by.claude.endedAt).toBe(NOW - 3600_000)
    expect(by.codex).toMatchObject({ id: B, branch: 'main', title: 'Add a retry to the sync job' })
    expect(by.copilot).toMatchObject({ id: C, branch: 'dev', title: 'Explain the build' })
    expect(sessions.map((s) => s.agent)).toEqual(['claude', 'codex', 'copilot'])
    expect(unread).toContain('gemini')
    expect(unread).not.toContain('claude')
  })

  it('skips sub agent files, files that are not sessions and files outside the age window', () => {
    put(claudeFile(A), claudeLines(work))
    put(path.join(roots.claude[0], '-work-app', A, 'subagents', `agent-${B}.jsonl`), claudeLines(work))
    put(claudeFile('notes'), claudeLines(work))
    put(claudeFile(D), claudeLines(work), NOW - (WINDOW_DAYS + 1) * 86_400_000)
    const { sessions } = listSessions({ roots, now: NOW })
    expect(sessions.map((s) => s.id)).toEqual([A])
  })

  it('survives a broken file, an empty file and a missing home', () => {
    put(claudeFile(A), ['{not json', '', '{"type":"user"'])
    put(claudeFile(B), [])
    const { sessions } = listSessions({ roots, now: NOW })
    expect(sessions).toHaveLength(2)
    expect(sessions.every((s) => s.title === '' && s.cwd === '' && !s.exists)).toBe(true)
    const none = listSessions({ roots: { claude: ['/nonexistent/x'], codex: [], copilot: [] }, now: NOW })
    expect(none.sessions).toEqual([])
  })

  it('reads only the head of a huge file', () => {
    const file = claudeFile(A)
    put(file, claudeLines(work))
    fs.appendFileSync(file, 'x'.repeat(HEAD_BYTES * 3) + '\n')
    fs.appendFileSync(file, JSON.stringify({ type: 'user', message: { content: 'LATE LINE' }, cwd: '/late' }) + '\n')
    const spy = vi.spyOn(fs, 'readSync')
    const { sessions } = listSessions({ roots, now: NOW })
    const reads = spy.mock.calls.map((c) => (c as unknown[])[3] as number)
    spy.mockRestore()
    expect(Math.max(...reads)).toBeLessThanOrEqual(HEAD_BYTES)
    expect(sessions[0]).toMatchObject({ cwd: work, title: 'Fix the login test' })
  })

  it('marks a folder that no longer exists', () => {
    put(claudeFile(A), claudeLines(path.join(home, 'gone')))
    const [s] = listSessions({ roots, now: NOW }).sessions
    expect(s.exists).toBe(false)
    expect(() => resumeRequest([s], 'claude', A)).toThrow(/Folderu/)
  })

  it('names the project of a folder and falls back to the folder name', () => {
    put(claudeFile(A), claudeLines(path.join(work, 'sub')))
    put(claudeFile(B), claudeLines(home))
    const { sessions } = listSessions({ roots, now: NOW, projects: [{ name: 'App', path: work }] })
    const by = Object.fromEntries(sessions.map((s) => [s.id, s]))
    expect(by[A]).toMatchObject({ project: work, projectName: 'App' })
    expect(by[B].projectName).toBe(path.basename(home))
  })
})

describe('token numbers', () => {
  it('joins the numbers the usage reader finds, per session, and leaves the rest without', async () => {
    put(claudeFile(A), [
      ...claudeLines(work),
      {
        type: 'assistant',
        sessionId: A,
        cwd: work,
        timestamp: '2026-11-11T09:02:00Z',
        uuid: 'u1',
        message: {
          id: 'm1',
          model: 'claude-x',
          usage: { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 3, cache_read_input_tokens: 4 }
        }
      }
    ])
    put(claudeFile(B), claudeLines(work))
    const index = new UsageIndex()
    const tokens = await index.sessionTotals({ claudeRoots: roots.claude, codexRoots: [], copilotRoots: [], now: NOW })
    const { sessions } = listSessions({ roots, now: NOW, tokens })
    const by = Object.fromEntries(sessions.map((s) => [s.id, s]))
    expect(by[A].tokens).toEqual({ input: 10, output: 20, cacheWrite: 3, cacheRead: 4 })
    expect(by[B].tokens).toBeUndefined()
  })
})

describe('resume', () => {
  it('builds the request from the listed session only, with the folder from the file', () => {
    put(claudeFile(A), claudeLines(work))
    const { sessions } = listSessions({ roots, now: NOW })
    expect(resumeRequest(sessions, 'claude', A)).toEqual({ kind: 'claude', cwd: work, projectId: undefined, resume: A })
    expect(agentSpec('claude').resumeArgs?.(A)).toEqual(['--resume', A])
    expect(agentSpec('codex').resumeArgs?.(A)).toEqual(['resume', A])
    expect(agentSpec('copilot').resumeArgs?.(A)).toEqual([`--resume=${A}`])
  })

  it('refuses an id or an agent that is not a clean listed one', () => {
    put(claudeFile(A), claudeLines(work))
    const { sessions } = listSessions({ roots, now: NOW })
    for (const bad of ['x; rm -rf ~', `${A} --yolo`, `${A}\n`, '$(id)', '--resume', '', `${A}/../x`, 42, null])
      expect(() => resumeRequest(sessions, 'claude', bad)).toThrow(/z listy/)
    expect(() => resumeRequest(sessions, 'shell', A)).toThrow(/z listy/)
    expect(() => resumeRequest(sessions, 'claude', B)).toThrow(/Odśwież/)
  })

  it('lists only ids in the canonical form, so a file name cannot carry a shell character', () => {
    put(claudeFile(`${A}; touch pwned`), claudeLines(work))
    put(claudeFile(`$(id)`), claudeLines(work))
    expect(listSessions({ roots, now: NOW }).sessions).toEqual([])
    expect(isSessionId(A)).toBe(true)
    expect(isSessionId(`${A}x`)).toBe(false)
  })
})

describe('text helpers', () => {
  it('cleans a title to one plain line', () => {
    expect(cleanTitle('\n\n  Hello\tworld ‮\u0007 \nsecond')).toBe('Hello world')
    expect(cleanTitle('a'.repeat(300))).toHaveLength(140)
    expect(cleanTitle('')).toBe('')
  })

  it('searches text, filters by agent and project, newest first', () => {
    put(claudeFile(A), claudeLines(work))
    put(
      codexFile(B),
      [
        { type: 'session_meta', payload: { id: B, cwd: home } },
        { type: 'event_msg', payload: { type: 'user_message', message: 'Retry sync' } }
      ],
      NOW - 100
    )
    const { sessions } = listSessions({ roots, now: NOW, projects: [{ name: 'App', path: work }] })
    const all = { query: '', agent: 'all' as const, project: '' }
    expect(filterSessions(sessions, all).map((s) => s.id)).toEqual([B, A])
    expect(filterSessions(sessions, { ...all, query: 'LOGIN test' }).map((s) => s.id)).toEqual([A])
    expect(filterSessions(sessions, { ...all, agent: 'codex' }).map((s) => s.id)).toEqual([B])
    expect(filterSessions(sessions, { ...all, project: work }).map((s) => s.id)).toEqual([A])
    expect(filterSessions(sessions, { ...all, query: 'nothing here' })).toEqual([])
  })

  it('finds only the words together and in order when the query is in double quotes', () => {
    put(claudeFile(A), claudeLines(work))
    put(
      codexFile(B),
      [
        { type: 'session_meta', payload: { id: B, cwd: home } },
        { type: 'event_msg', payload: { type: 'user_message', message: 'Retry sync' } }
      ],
      NOW - 100
    )
    const { sessions } = listSessions({ roots, now: NOW, projects: [{ name: 'App', path: work }] })
    const all = { query: '', agent: 'all' as const, project: '' }
    expect(filterSessions(sessions, { ...all, query: 'test login' }).map((s) => s.id)).toEqual([A])
    expect(filterSessions(sessions, { ...all, query: '"login test"' }).map((s) => s.id)).toEqual([A])
    expect(filterSessions(sessions, { ...all, query: '"test login"' })).toEqual([])
    expect(filterSessions(sessions, { ...all, query: '"LOGIN TEST"' }).map((s) => s.id)).toEqual([A])
    expect(filterSessions(sessions, { ...all, query: '"login test" codex' })).toEqual([])
  })
})

describe('queryTerms', () => {
  it('separates phrases from words', () => {
    expect(queryTerms('Fix "Login  Test" codex')).toEqual({ words: ['fix', 'codex'], phrases: ['login test'] })
    expect(queryTerms('"a" "b c"')).toEqual({ words: [], phrases: ['a', 'b c'] })
  })

  it('ignores an opening quote without a closing one and empty quotes', () => {
    expect(queryTerms('"login te')).toEqual({ words: ['login', 'te'], phrases: [] })
    expect(queryTerms('"" login')).toEqual({ words: ['login'], phrases: [] })
  })
})
