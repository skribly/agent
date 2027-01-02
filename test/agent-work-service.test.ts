/*
 * Tests of the reader behind the Agent work view (services/agent-work.ts) on a made-up home folder and a real git
 * repository: the sessions of one day with their files, commits and tokens, the work of a sub agent, a session of
 * another day, an agent without consent, an archived session, one whole session and wrong input. The day is today, or
 * yesterday in the first ten minutes after midnight, so the made-up session never crosses it.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const world = vi.hoisted(() => ({
  consent: { claude: true, codex: true } as Record<string, boolean>,
  chats: [] as unknown[],
  home: ''
}))

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() }, BrowserWindow: vi.fn<() => void>(), dialog: {} }))
vi.mock('../src/main/store', () => ({
  dataDir: () => os.tmpdir(),
  readJson: <T>(name: string, fallback: T): T => (name === 'chats' ? (world.chats as T) : fallback),
  writeJson: <T>(_name: string, value: T): T => value
}))
vi.mock('../src/main/services/projects', () => ({ listProjects: () => [] }))
vi.mock('../src/main/services/pty', () => ({ createTerminal: async () => ({}), getTerminal: () => undefined }))
vi.mock('../src/main/services/history-consent', () => ({
  ensureHistoryConsent: async () => world.consent,
  getHistoryConsent: () => world.consent
}))

import { commitsIn, workDay, workSession } from '../src/main/services/agent-work'
import { localDay } from '@shared/usage'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'
const midnight = new Date().setHours(0, 0, 0, 0)
const START = Date.now() - midnight > 10 * 60_000 ? midnight + 60_000 : midnight - 2 * 3_600_000
const TODAY = localDay(START)
const YESTERDAY = localDay(START - 86_400_000)
const saved = {
  claude: process.env.CLAUDE_CONFIG_DIR,
  codex: process.env.CODEX_HOME,
  copilot: process.env.COPILOT_HOME
}
let repo = ''

const git = (args: string[], at: number): void => {
  const date = new Date(at).toISOString()
  execFileSync('git', args, {
    cwd: repo,
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    stdio: 'ignore'
  })
}

const put = (file: string, lines: unknown[], at: number): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`)
  fs.utimesSync(file, new Date(at), new Date(at))
}

const edit = (id: string, at: number, file: string, more = {}): unknown[] => [
  {
    type: 'assistant',
    timestamp: new Date(at).toISOString(),
    sessionId: A,
    cwd: repo,
    message: {
      id: `msg-${id}`,
      role: 'assistant',
      model: 'claude-opus-5-5',
      content: [{ type: 'tool_use', id, name: 'Edit', input: { file_path: path.join(repo, file) } }],
      usage: { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 70 }
    },
    ...more
  },
  {
    type: 'user',
    timestamp: new Date(at + 1000).toISOString(),
    cwd: repo,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
    ...more
  }
]
const says = (at: number, text: string): unknown => ({
  type: 'user',
  timestamp: new Date(at).toISOString(),
  cwd: repo,
  message: { role: 'user', content: text }
})

beforeAll(() => {
  world.home = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-work-'))
  repo = path.join(world.home, 'app')
  fs.mkdirSync(repo)
  process.env.CLAUDE_CONFIG_DIR = path.join(world.home, 'claude')
  process.env.CODEX_HOME = path.join(world.home, 'codex')
  process.env.COPILOT_HOME = path.join(world.home, 'copilot')
  git(['init', '-q'], START)
  git(['config', 'user.email', 'test@example.com'], START)
  git(['config', 'user.name', 'Test'], START)
  git(['commit', '-q', '--allow-empty', '-m', 'feat: long before'], START - 5 * 86_400_000)
  git(['commit', '-q', '--allow-empty', '-m', 'feat: by the agent'], START + 90_000)
  const claude = path.join(world.home, 'claude', 'projects', '-app')
  put(
    path.join(claude, `${A}.jsonl`),
    [says(START, 'Dodaj eksport'), ...edit('t1', START + 60_000, 'a.ts')],
    START + 61_000
  )
  put(
    path.join(claude, A, 'subagents', 'agent-1.jsonl'),
    edit('t2', START + 62_000, 'b.ts', { isSidechain: true }),
    START + 63_000
  )
  put(path.join(claude, `${B}.jsonl`), [says(START - 86_400_000, 'Wczoraj')], START - 86_400_000)
  put(
    path.join(world.home, 'codex', 'sessions', '2026', '12', '01', `rollout-2026-12-01T10-00-00-${C}.jsonl`),
    [
      { type: 'session_meta', timestamp: new Date(START).toISOString(), payload: { id: C, cwd: repo } },
      {
        type: 'response_item',
        timestamp: new Date(START).toISOString(),
        payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Popraw' }] }
      }
    ],
    START + 1000
  )
})
beforeEach(() => {
  world.consent = { claude: true, codex: true }
  world.chats = []
})
const back = (name: string, value: string | undefined): void => {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}
afterAll(() => {
  back('CLAUDE_CONFIG_DIR', saved.claude)
  back('CODEX_HOME', saved.codex)
  back('COPILOT_HOME', saved.copilot)
  fs.rmSync(world.home, { recursive: true, force: true })
})

describe('workDay', () => {
  it('gives the sessions of the day with the files of a sub agent, the commits and the tokens', async () => {
    const day = await workDay(TODAY)
    expect(day.sessions.map((s) => s.id).toSorted()).toEqual([A, C])
    expect(day.unread).toBe(0)
    const session = day.sessions.find((s) => s.id === A)
    expect(session).toMatchObject({
      prompts: 1,
      files: ['a.ts', 'b.ts'],
      commits: 1,
      end: 'open',
      title: 'Dodaj eksport'
    })
    expect(session?.usage).toMatchObject([{ agent: 'claude', model: 'claude-opus-5-5', output: 40, cacheRead: 140 }])
  })

  it('puts a session of yesterday only under yesterday', async () => {
    expect((await workDay(YESTERDAY)).sessions.map((s) => s.id)).toEqual([B])
  })

  it('leaves out an agent without consent and names it', async () => {
    world.consent = { claude: false, codex: true }
    const day = await workDay(TODAY)
    expect(day.sessions.map((s) => s.id)).toEqual([C])
    expect(day.withheld).toContain('claude')
    await expect(workSession('claude', A)).rejects.toThrow('Nie masz zgody')
  })

  it('refuses a date that is not one', async () => {
    await expect(workDay('2026-13-01')).rejects.toThrow('Niepoprawna data.')
    await expect(workDay(undefined as unknown as string)).rejects.toThrow('Niepoprawna data.')
  })
})

describe('workSession', () => {
  it('gives one whole session with its events in order', async () => {
    const detail = await workSession('claude', A)
    expect(detail.events.map((e) => e.kind)).toEqual(['prompt', 'file', 'file', 'commit'])
    expect(detail.cut).toBe(false)
    expect(detail.session.commits).toBe(1)
  })

  it('refuses an unknown session and an id that is not one', async () => {
    await expect(workSession('claude', '99999999-9999-4999-8999-999999999999')).rejects.toThrow('nie ma już na liście')
    await expect(workSession('claude', '../../etc/passwd')).rejects.toThrow('To nie jest sesja z listy.')
    await expect(workSession('gemini', A)).rejects.toThrow('To nie jest sesja z listy.')
  })
})

describe('commitsIn', () => {
  it('reads the commits of the folder and answers with none outside a repository', async () => {
    expect((await commitsIn(repo)).map((c) => c.subject)).toEqual(['feat: long before', 'feat: by the agent'])
    expect(await commitsIn(world.home)).toEqual([])
    expect(await commitsIn(path.join(world.home, 'gone'))).toEqual([])
  })
})
