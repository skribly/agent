/*
 * Tests for the usage board, with small fixture session files written to a temporary folder: the Copilot CLI
 * source (input split from its cache counts, one count per event id, only events.jsonl), the project each
 * session ran in for Claude, Codex and Copilot, rows per day, agent and project, a period that grows and
 * shrinks, the "no data" statement for agents without usage numbers, and the CSV of the visible table.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { must } from './helpers/must'
import { UsageIndex } from '../src/main/services/usage'
import {
  boardCsv,
  boardTotals,
  buildCoverage,
  csvCell,
  groupBoard,
  projectOf,
  totalColumn,
  unmeasuredKinds,
  type BoardDims
} from '@shared/usage'
import type { AgentId, UsageBoardRow } from '@shared/types'

const NOW = Date.parse('2026-11-11T12:00:00Z')
const WARSAW = 'Europe/Warsaw'
const ALL_AGENTS: AgentId[] = [
  'claude',
  'codex',
  'cursor',
  'gemini',
  'opencode',
  'aider',
  'copilot',
  'amp',
  'droid',
  'qwen',
  'goose',
  'crush',
  'kimi',
  'grok',
  'antigravity'
]
let dir: string
let claudeDir: string
let codexDir: string
let copilotDir: string

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-board-'))
  claudeDir = path.join(dir, 'claude', 'projects')
  codexDir = path.join(dir, 'codex', 'sessions')
  copilotDir = path.join(dir, 'copilot', 'session-state')
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const put = (file: string, lines: unknown[]): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l)) + '\n').join(''))
  const t = new Date(NOW)
  fs.utimesSync(file, t, t)
}

const copilotStart = (cwd: string, sessionId = 'sess-1') => ({
  type: 'session.start',
  id: `start-${sessionId}`,
  timestamp: '2026-11-11T08:00:00.000Z',
  data: { sessionId, context: { cwd, gitRoot: cwd } }
})
const copilotRecord = (
  id: string,
  ts: string,
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number },
  model = 'gpt-5.6-luna'
) => ({
  type: 'session.usage_record',
  id,
  timestamp: ts,
  data: { usage: { model, reasoningTokens: 7, cost: 1, ...usage } }
})
const claudeMsg = (id: string, ts: string, cwd: string | undefined, input = 1) => ({
  type: 'assistant',
  timestamp: ts,
  sessionId: 'S1',
  uuid: `u-${id}`,
  ...(cwd === undefined ? {} : { cwd }),
  message: {
    id,
    model: 'claude-sonnet-5-5',
    usage: { input_tokens: input, output_tokens: 2, cache_creation_input_tokens: 3, cache_read_input_tokens: 4 }
  }
})
const codexMeta = (cwd: string) => ({ timestamp: '2026-11-11T08:00:00Z', type: 'session_meta', payload: { cwd } })
const codexCount = (ts: string, input: number, cached: number, output: number) => ({
  timestamp: ts,
  type: 'event_msg',
  payload: {
    type: 'token_count',
    info: {
      total_token_usage: {
        input_tokens: input,
        cached_input_tokens: cached,
        cache_write_input_tokens: 0,
        output_tokens: output,
        reasoning_output_tokens: 0,
        total_tokens: input + output
      }
    }
  }
})

const board = (index = new UsageIndex(), days = 14, projects: Array<{ name: string; path: string }> = []) =>
  index.board({
    claudeRoots: [claudeDir],
    codexRoots: [codexDir],
    copilotRoots: [copilotDir],
    timeZone: WARSAW,
    now: NOW,
    days,
    projects
  })

describe('Copilot CLI files', () => {
  it('splits its input from the cache counts that the input contains', async () => {
    put(path.join(copilotDir, 's1', 'events.jsonl'), [
      copilotStart('/work/board'),
      copilotRecord('r1', '2026-11-11T08:01:00.000Z', {
        inputTokens: 15525,
        outputTokens: 618,
        cacheReadTokens: 10110,
        cacheWriteTokens: 5412
      }),
      copilotRecord('r2', '2026-11-11T08:02:00.000Z', {
        inputTokens: 32059,
        outputTokens: 529,
        cacheReadTokens: 15522,
        cacheWriteTokens: 16534
      })
    ])
    const data = await board()
    expect(data.rows).toHaveLength(1)
    expect(data.rows[0]).toMatchObject({
      date: '2026-11-11',
      agent: 'copilot',
      project: '/work/board',
      input: 15525 - 10110 - 5412 + (32059 - 15522 - 16534),
      output: 618 + 529,
      cacheWrite: 5412 + 16534,
      cacheRead: 10110 + 15522
    })
    expect(data.records.copilot).toBe(2)
  })

  it('never lets a part of the input go below zero', async () => {
    put(path.join(copilotDir, 's1', 'events.jsonl'), [
      copilotStart('/work/board'),
      copilotRecord('r1', '2026-11-11T08:01:00.000Z', {
        inputTokens: 10,
        outputTokens: 1,
        cacheReadTokens: 20,
        cacheWriteTokens: 5
      })
    ])
    expect((await board()).rows[0]).toMatchObject({ input: 0, cacheRead: 20, cacheWrite: 5 })
  })

  it('counts an event once when its id is in two files, and ignores other jsonl files and other events', async () => {
    const record = copilotRecord('same', '2026-11-11T08:01:00.000Z', {
      inputTokens: 100,
      outputTokens: 10,
      cacheReadTokens: 0,
      cacheWriteTokens: 0
    })
    put(path.join(copilotDir, 'a', 'events.jsonl'), [copilotStart('/work/a', 'a'), record])
    put(path.join(copilotDir, 'b', 'events.jsonl'), [
      copilotStart('/work/a', 'b'),
      record,
      { type: 'session.shutdown' }
    ])
    put(path.join(copilotDir, 'b', 'notes.jsonl'), [record])
    const data = await board()
    expect(data.rows.map((r) => r.input)).toEqual([100])
    expect(must(data.sources.find((s) => s.agent === 'copilot')).files).toBe(2)
  })

  it('cuts days in the local time zone and drops use outside the period', async () => {
    put(path.join(copilotDir, 's1', 'events.jsonl'), [
      copilotStart('/work/board'),
      copilotRecord('late', '2026-11-10T23:30:00.000Z', {
        inputTokens: 5,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0
      }),
      copilotRecord('old', '2026-10-01T10:00:00.000Z', {
        inputTokens: 999,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0
      })
    ])
    const data = await board()
    expect(data.rows.map((r) => [r.date, r.input])).toEqual([['2026-11-11', 5]])
  })
})

describe('the project of a session', () => {
  it('is the folder recorded in Claude, Codex and Copilot files, and empty when a file does not say', async () => {
    put(path.join(claudeDir, 'p', 'a.jsonl'), [
      claudeMsg('a', '2026-11-11T08:00:00Z', '/work/board'),
      claudeMsg('b', '2026-11-11T08:01:00Z', undefined)
    ])
    put(path.join(codexDir, 'r.jsonl'), [codexMeta('/work/api'), codexCount('2026-11-11T08:00:00Z', 100, 40, 10)])
    put(path.join(copilotDir, 's', 'events.jsonl'), [
      copilotStart('/work/site'),
      copilotRecord('r', '2026-11-11T08:00:00.000Z', {
        inputTokens: 10,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0
      })
    ])
    const rows = (await board()).rows
    const by = (agent: string) => rows.filter((r) => r.agent === agent).map((r) => r.project)
    expect(by('claude').toSorted()).toEqual(['', '/work/board'])
    expect(by('codex')).toEqual(['/work/api'])
    expect(by('copilot')).toEqual(['/work/site'])
    expect(must(rows.find((r) => r.project === '')).projectName).toBe('')
  })

  it('names a known project by the longest folder that contains the session folder', () => {
    const known = [
      { name: 'board', path: '/work/board' },
      { name: 'board-admin', path: '/work/board/admin' }
    ]
    expect(projectOf('/work/board/admin/src', known)).toEqual({ path: '/work/board/admin', name: 'board-admin' })
    expect(projectOf('/work/board/', known)).toEqual({ path: '/work/board', name: 'board' })
    expect(projectOf('/work/boardgames', known)).toEqual({ path: '/work/boardgames', name: 'boardgames' })
    expect(projectOf('/elsewhere/tool', known)).toEqual({ path: '/elsewhere/tool', name: 'tool' })
    expect(projectOf('C:\\Users\\a\\proj\\sub', [{ name: 'proj', path: 'C:\\Users\\a\\proj' }]).name).toBe('proj')
    expect(projectOf('', known)).toEqual({ path: '', name: '' })
  })

  it('puts the sessions of one known project in one row per day and agent', async () => {
    put(path.join(claudeDir, 'p', 'a.jsonl'), [
      claudeMsg('a', '2026-11-11T08:00:00Z', '/work/board'),
      claudeMsg('b', '2026-11-11T08:01:00Z', '/work/board/admin')
    ])
    const rows = (await board(new UsageIndex(), 14, [{ name: 'board', path: '/work/board' }])).rows
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ projectName: 'board', input: 2, output: 4, cacheWrite: 6, cacheRead: 8 })
  })
})

const file = () => path.join(claudeDir, 'p', 'a.jsonl')

const lines = () => [
  claudeMsg('today', '2026-11-11T08:00:00Z', '/work/board', 1),
  claudeMsg('week', '2026-11-03T08:00:00Z', '/work/board', 10),
  claudeMsg('month', '2026-10-20T08:00:00Z', '/work/board', 100)
]

describe('the period', () => {
  it('shows more days when it grows and fewer when it shrinks, with the same index', async () => {
    put(file(), lines())
    const index = new UsageIndex()
    expect(sum((await board(index, 7)).rows)).toBe(1)
    expect(sum((await board(index, 14)).rows)).toBe(11)
    expect(sum((await board(index, 30)).rows)).toBe(111)
    expect(sum((await board(index, 7)).rows)).toBe(1)
    expect(sum((await board(index, 30)).rows)).toBe(111)
  })

  it('returns every day of the period as a key, newest last', async () => {
    put(file(), lines())
    const data = await board(new UsageIndex(), 7)
    expect(data.days).toHaveLength(7)
    expect(data.days[6]).toBe('2026-11-11')
  })

  it('reads only what was appended the second time and gives the numbers of a full read', async () => {
    put(file(), lines().slice(0, 1))
    const index = new UsageIndex()
    await board(index, 30)
    fs.appendFileSync(file(), JSON.stringify(claudeMsg('later', '2026-11-11T09:00:00Z', '/work/board', 1000)) + '\n')
    fs.utimesSync(file(), new Date(NOW + 1000), new Date(NOW + 1000))
    const again = await board(index, 30)
    const fresh = await board(new UsageIndex(), 30)
    expect(again.rows).toEqual(fresh.rows)
    expect(again.rows[0].input).toBe(1001)
  })
})

const sum = (rows: UsageBoardRow[]) => rows.reduce((n, r) => n + r.input, 0)

describe('what can be measured for each agent', () => {
  it('says "no data" for agents without a source and never gives them a row', async () => {
    put(path.join(claudeDir, 'p', 'a.jsonl'), [claudeMsg('a', '2026-11-11T08:00:00Z', '/work/board')])
    const data = await board()
    const coverage = buildCoverage(ALL_AGENTS, data)
    expect(coverage.map((c) => c.agent)).toEqual(ALL_AGENTS)
    const status = (id: string) => must(coverage.find((c) => c.agent === id))
    expect(status('claude')).toMatchObject({ status: 'measured', files: 1, records: 1 })
    for (const id of ALL_AGENTS.filter((a) => !['claude', 'codex', 'copilot'].includes(a)))
      expect(status(id)).toEqual({ agent: id, status: 'no-data', files: 0, records: 0, folders: [] })
    expect(new Set(data.rows.map((r) => r.agent))).toEqual(new Set(['claude']))
  })

  it('says "none" for a source that was read but left no usage in the period, not zero', async () => {
    put(path.join(codexDir, 'r.jsonl'), [
      codexMeta('/work/api'),
      { type: 'event_msg', payload: { type: 'task_started' } }
    ])
    const data = await board()
    expect(data.rows).toEqual([])
    expect(buildCoverage(ALL_AGENTS, data).find((c) => c.agent === 'codex')).toMatchObject({
      status: 'none',
      files: 1,
      records: 0
    })
    expect(buildCoverage(ALL_AGENTS, data).find((c) => c.agent === 'copilot')).toMatchObject({
      status: 'no-data',
      files: 0
    })
  })

  it('has no data when nothing is installed at all', async () => {
    const data = await board()
    expect(data.rows).toEqual([])
    const coverage = buildCoverage(ALL_AGENTS, data)
    expect(coverage.filter((c) => c.status === 'measured')).toEqual([])
    expect(coverage.filter((c) => c.status === 'no-data')).toHaveLength(ALL_AGENTS.length)
  })
})

const dims = (day: boolean, agent: boolean, project: boolean): BoardDims => ({ day, agent, project })

describe('the table and its CSV', () => {
  const rows: UsageBoardRow[] = [
    {
      date: '2026-11-10',
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      project: '/w/a',
      projectName: 'a',
      input: 1,
      output: 2,
      cacheWrite: 3,
      cacheRead: 4
    },
    {
      date: '2026-11-11',
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      project: '/w/a',
      projectName: 'a',
      input: 10,
      output: 20,
      cacheWrite: 30,
      cacheRead: 40
    },
    {
      date: '2026-11-11',
      agent: 'codex',
      model: 'gpt-5.6-luna',
      project: '/w/b',
      projectName: 'b',
      input: 5,
      output: 5,
      cacheWrite: 0,
      cacheRead: 50
    }
  ]

  it('adds up the rows over the dimensions that are off', () => {
    const byAgent = groupBoard(rows, dims(false, true, false))
    expect(byAgent.map((l) => [l.agent, l.input, l.cacheRead])).toEqual([
      ['claude', 11, 44],
      ['codex', 5, 50]
    ])
    const byDay = groupBoard(rows, dims(true, false, false))
    expect(byDay.map((l) => [l.date, l.output])).toEqual([
      ['2026-11-11', 25],
      ['2026-11-10', 2]
    ])
    expect(groupBoard(rows, dims(true, true, true))).toHaveLength(3)
    expect(boardTotals(rows)).toEqual({ input: 16, output: 27, cacheWrite: 33, cacheRead: 94 })
  })

  it('writes the visible lines with the four kinds apart and a total that names its kinds', () => {
    const d = dims(false, true, true)
    const csv = boardCsv(groupBoard(rows, d), d, ['input', 'output', 'cacheWrite'])
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv.slice(1).split('\r\n')).toEqual([
      'agent,project,input,output,cache_write,cache_read,total_input_plus_output_plus_cache_write',
      'claude,/w/a,11,22,33,44,66',
      'codex,/w/b,5,5,,50,10',
      ''
    ])
    expect(totalColumn(['cacheRead', 'input'])).toBe('total_input_plus_cache_read')
  })

  it('marks a kind that an agent does not report, and only when no agent in the line reports it', () => {
    const codexOnly = must(groupBoard(rows, dims(false, true, false)).find((l) => l.agent === 'codex'))
    expect(codexOnly.unmeasured).toEqual(['cacheWrite'])
    const claudeOnly = must(groupBoard(rows, dims(false, true, false)).find((l) => l.agent === 'claude'))
    expect(claudeOnly.unmeasured).toEqual([])
    expect(groupBoard(rows, dims(false, false, false))[0].unmeasured).toEqual([])
    expect(unmeasuredKinds(['codex'])).toEqual(['cacheWrite'])
    expect(unmeasuredKinds(['codex', 'claude'])).toEqual([])
    expect(unmeasuredKinds([])).toEqual([])
  })

  it('has a header and no line for an empty table', () => {
    const d = dims(true, true, true)
    expect(boardCsv([], d, ['input']).slice(1)).toBe(
      'date,agent,project,input,output,cache_write,cache_read,total_input\r\n'
    )
  })

  it('quotes cells and defuses formulas', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(csvCell('@cmd')).toBe("'@cmd")
    expect(csvCell(-5)).toBe('-5')
  })
})
