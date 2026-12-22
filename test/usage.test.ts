/*
 * Tests for the token chart numbers, with small fixture session files written to a temporary folder:
 * sub agent files, one count per message across files, the four kinds kept apart, local day buckets around
 * midnight, Codex use attributed to the day it happened, incremental reading equal to a full read, folder
 * overrides, and the series the chart draws.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { must } from './helpers/must'
import { UsageIndex, claudeRoots, codexRoots } from '../src/main/services/usage'
import {
  DEFAULT_KINDS,
  OTHER_SERIES,
  USAGE_KINDS,
  buildCoverage,
  buildSeries,
  lastDays,
  localDay,
  sumKinds,
  totalsByKind
} from '@shared/usage'
import type { UsageReport } from '@shared/types'

const NOW = Date.parse('2026-11-11T12:00:00Z')
const WARSAW = 'Europe/Warsaw'
let dir: string
let claudeDir: string
let codexDir: string
let copilotDir: string

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-usage-'))
  claudeDir = path.join(dir, 'claude', 'projects')
  codexDir = path.join(dir, 'codex', 'sessions')
  copilotDir = path.join(dir, 'copilot', 'session-state')
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const touch = (file: string): void => {
  const t = new Date(NOW)
  fs.utimesSync(file, t, t)
}
const put = (file: string, lines: unknown[], append = false): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const text = lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l)) + '\n').join('')
  if (append) fs.appendFileSync(file, text)
  else fs.writeFileSync(file, text)
  touch(file)
}
const usage = (input: number, output: number, write: number, read: number) => ({
  input_tokens: input,
  output_tokens: output,
  cache_creation_input_tokens: write,
  cache_read_input_tokens: read
})
const msg = (id: string, ts: string, u: ReturnType<typeof usage>, extra: Record<string, unknown> = {}) => ({
  type: 'assistant',
  timestamp: ts,
  sessionId: 'S1',
  uuid: `u-${id}-${ts}`,
  message: { id, model: 'claude-sonnet-5-5', usage: u },
  ...extra
})
const scan = (index = new UsageIndex(), timeZone = WARSAW) =>
  index.scan({ claudeRoots: [claudeDir], codexRoots: [codexDir], copilotRoots: [copilotDir], timeZone, now: NOW })
const sumAll = (r: UsageReport) => totalsByKind(r)
const day = (r: UsageReport, date: string) => must(r.days.find((d) => d.date === date))

describe('Claude files', () => {
  it('counts sub agent and workflow files, not only the top level files', async () => {
    put(path.join(claudeDir, 'proj', 's1.jsonl'), [msg('a', '2026-11-11T08:00:00Z', usage(1, 2, 3, 4))])
    put(path.join(claudeDir, 'proj', 's1', 'subagents', 'agent-x.jsonl'), [
      msg('b', '2026-11-11T08:05:00Z', usage(10, 20, 30, 40), { isSidechain: true })
    ])
    put(path.join(claudeDir, 'proj', 's1', 'subagents', 'workflows', 'wf1', 'agent-y.jsonl'), [
      msg('c', '2026-11-11T08:06:00Z', usage(100, 200, 300, 400), { isSidechain: true })
    ])
    const r = await scan()
    expect(sumAll(r)).toEqual({ input: 111, output: 222, cacheWrite: 333, cacheRead: 444 })
    expect(must(r.sources.find((s) => s.agent === 'claude')).files).toBe(3)
  })

  it('counts a message once when the same id is in several files', async () => {
    const line = msg('dup', '2026-11-11T08:00:00Z', usage(5, 50, 500, 5000))
    put(path.join(claudeDir, 'proj', 'old.jsonl'), [line])
    put(path.join(claudeDir, 'proj', 'resumed.jsonl'), [line, msg('new', '2026-11-11T09:00:00Z', usage(1, 1, 1, 1))])
    expect(sumAll(await scan())).toEqual({ input: 6, output: 51, cacheWrite: 501, cacheRead: 5001 })
  })

  it('counts a message once across repeated lines and keeps the line with the most output', async () => {
    put(path.join(claudeDir, 'proj', 'a.jsonl'), [
      msg('m', '2026-11-11T08:00:00Z', usage(7, 10, 100, 1000)),
      msg('m', '2026-11-11T08:00:01Z', usage(7, 10, 100, 1000)),
      msg('m', '2026-11-11T08:00:02Z', usage(7, 90, 100, 1000))
    ])
    put(path.join(claudeDir, 'proj', 'b.jsonl'), [msg('m', '2026-11-11T08:00:02Z', usage(7, 40, 100, 1000))])
    expect(sumAll(await scan())).toEqual({ input: 7, output: 90, cacheWrite: 100, cacheRead: 1000 })
  })

  it('skips synthetic messages, lines without usage and damaged lines', async () => {
    put(path.join(claudeDir, 'proj', 'a.jsonl'), [
      {
        type: 'assistant',
        timestamp: '2026-11-11T08:00:00Z',
        message: { id: 's', model: '<synthetic>', usage: usage(9, 9, 9, 9) }
      },
      { type: 'user', timestamp: '2026-11-11T08:00:00Z', message: { content: 'hi' } },
      '{"message": {"usage": broken',
      msg('ok', '2026-11-11T08:00:00Z', usage(1, 1, 1, 1))
    ])
    expect(sumAll(await scan())).toEqual({ input: 1, output: 1, cacheWrite: 1, cacheRead: 1 })
  })

  it('splits by model', async () => {
    put(path.join(claudeDir, 'proj', 'a.jsonl'), [
      msg('a', '2026-11-11T08:00:00Z', usage(1, 1, 0, 0)),
      {
        ...msg('b', '2026-11-11T08:00:00Z', usage(2, 2, 0, 0)),
        message: { id: 'b', model: 'claude-opus-5-5', usage: usage(2, 2, 0, 0) }
      }
    ])
    const rows = day(await scan(), '2026-11-11').rows
    expect(rows.map((r) => [r.agent, r.model, r.input])).toEqual([
      ['claude', 'claude-opus-5-5', 2],
      ['claude', 'claude-sonnet-5-5', 1]
    ])
  })

  it('counts distinct sessions per day, sub agent files sharing the session of their parent', async () => {
    put(path.join(claudeDir, 'proj', 's1.jsonl'), [msg('a', '2026-11-11T08:00:00Z', usage(1, 1, 0, 0))])
    put(path.join(claudeDir, 'proj', 's1', 'subagents', 'agent-x.jsonl'), [
      msg('b', '2026-11-11T08:01:00Z', usage(1, 1, 0, 0))
    ])
    put(path.join(claudeDir, 'proj', 's2.jsonl'), [
      msg('c', '2026-11-11T08:02:00Z', usage(1, 1, 0, 0), { sessionId: 'S2' })
    ])
    expect(day(await scan(), '2026-11-11').sessions).toBe(2)
  })
})

describe('the four kinds', () => {
  it('keeps cache reads out of the default series and the default total', async () => {
    put(path.join(claudeDir, 'proj', 'a.jsonl'), [msg('a', '2026-11-11T08:00:00Z', usage(10, 20, 30, 9_000_000))])
    const r = await scan()
    const chart = buildSeries(r, 'kind', DEFAULT_KINDS)
    expect(chart.series.map((s) => s.id)).toEqual(['input', 'output', 'cacheWrite'])
    expect(chart.total).toBe(60)
    const all = buildSeries(r, 'kind', USAGE_KINDS)
    expect(all.series.map((s) => s.id)).toEqual(['input', 'output', 'cacheWrite', 'cacheRead'])
    expect(all.total).toBe(9_000_060)
    const today = all.data[all.data.length - 1]
    expect(today[all.series[3].key]).toBe(9_000_000)
    expect(today[all.series[0].key]).toBe(10)
  })

  it('sums only the kinds it is asked for', () => {
    const counts = { input: 1, output: 2, cacheWrite: 4, cacheRead: 8 }
    expect(sumKinds(counts, DEFAULT_KINDS)).toBe(7)
    expect(sumKinds(counts, ['cacheRead'])).toBe(8)
  })
})

describe('local days', () => {
  it('cuts the day at local midnight, not at UTC midnight', async () => {
    put(path.join(claudeDir, 'proj', 'a.jsonl'), [
      msg('before', '2026-11-10T22:59:59Z', usage(1, 0, 0, 0)),
      msg('after', '2026-11-10T23:00:00Z', usage(10, 0, 0, 0)),
      msg('late', '2026-11-10T23:30:00Z', usage(100, 0, 0, 0))
    ])
    const r = await scan()
    expect(day(r, '2026-11-10').rows[0].input).toBe(1)
    expect(day(r, '2026-11-11').rows[0].input).toBe(110)
  })

  it('uses the zone it is given', async () => {
    put(path.join(claudeDir, 'proj', 'a.jsonl'), [msg('x', '2026-11-11T03:00:00Z', usage(5, 0, 0, 0))])
    const la = await scan(new UsageIndex(), 'America/Los_Angeles')
    expect(day(la, '2026-11-10').rows[0].input).toBe(5)
    expect(day(la, '2026-11-11').rows).toEqual([])
    const tokyo = await scan(new UsageIndex(), 'Asia/Tokyo')
    expect(day(tokyo, '2026-11-11').rows[0].input).toBe(5)
  })

  it('gives 14 whole days that end on the local day of now', async () => {
    const r = await scan()
    expect(r.days).toHaveLength(14)
    expect(r.days[13].date).toBe('2026-11-11')
    expect(r.days[0].date).toBe('2026-10-29')
    expect(r.timeZone).toBe(WARSAW)
  })

  it('lists days correctly across a daylight saving change and a year end', () => {
    expect(lastDays(3, '2026-10-26')).toEqual(['2026-10-24', '2026-10-25', '2026-10-26'])
    expect(lastDays(3, '2027-01-01')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01'])
    expect(localDay(Date.parse('2026-03-29T00:30:00Z'), WARSAW)).toBe('2026-03-29')
  })

  it('drops use outside the window', async () => {
    put(path.join(claudeDir, 'proj', 'a.jsonl'), [
      msg('old', '2026-10-01T08:00:00Z', usage(99, 0, 0, 0)),
      msg('new', '2026-10-29T08:00:00Z', usage(1, 0, 0, 0))
    ])
    const r = await scan()
    expect(sumAll(r).input).toBe(1)
    expect(day(r, '2026-10-29').rows[0].input).toBe(1)
  })
})

const ctx = (ts: string, model: string) => ({ timestamp: ts, type: 'turn_context', payload: { model } })
const count = (ts: string, input: number, cached: number, output: number) => ({
  timestamp: ts,
  type: 'event_msg',
  payload: {
    type: 'token_count',
    info: {
      total_token_usage: {
        input_tokens: input,
        cached_input_tokens: cached,
        output_tokens: output,
        reasoning_output_tokens: 0,
        total_tokens: input + output
      }
    }
  }
})

describe('Codex files', () => {
  it('attributes the difference of the running total to the day it was used', async () => {
    put(path.join(codexDir, '2026', '11', '09', 'rollout-a.jsonl'), [
      ctx('2026-11-09T10:00:00Z', 'gpt-5-codex'),
      count('2026-11-09T10:01:00Z', 1000, 600, 100),
      count('2026-11-09T10:01:30Z', 1000, 600, 100),
      count('2026-11-10T10:00:00Z', 3000, 2000, 400),
      count('2026-11-11T09:00:00Z', 3500, 2200, 450)
    ])
    const r = await scan()
    const row = (date: string) => must(day(r, date).rows.find((x) => x.agent === 'codex'))
    expect(row('2026-11-09')).toMatchObject({
      model: 'gpt-5-codex',
      input: 400,
      output: 100,
      cacheWrite: 0,
      cacheRead: 600
    })
    expect(row('2026-11-10')).toMatchObject({ input: 600, output: 300, cacheRead: 1400 })
    expect(row('2026-11-11')).toMatchObject({ input: 300, output: 50, cacheRead: 200 })
    expect(sumAll(r)).toEqual({ input: 1300, output: 450, cacheWrite: 0, cacheRead: 2200 })
  })

  it('does not put the lifetime total of an old session into the window', async () => {
    put(path.join(codexDir, '2026', '09', '01', 'rollout-old.jsonl'), [
      ctx('2026-09-01T10:00:00Z', 'gpt-5-codex'),
      count('2026-09-01T10:01:00Z', 50_000, 0, 5000),
      count('2026-11-11T09:00:00Z', 50_100, 0, 5010)
    ])
    expect(sumAll(await scan())).toEqual({ input: 100, output: 10, cacheWrite: 0, cacheRead: 0 })
  })

  it('treats a total that goes down as a restarted counter', async () => {
    put(path.join(codexDir, 'r.jsonl'), [
      count('2026-11-11T08:00:00Z', 1000, 0, 100),
      count('2026-11-11T09:00:00Z', 200, 0, 20)
    ])
    expect(sumAll(await scan())).toEqual({ input: 1200, output: 120, cacheWrite: 0, cacheRead: 0 })
  })

  it('names the model unknown when no turn context was logged', async () => {
    put(path.join(codexDir, 'r.jsonl'), [count('2026-11-11T08:00:00Z', 10, 0, 1)])
    expect(day(await scan(), '2026-11-11').rows[0].model).toBe('unknown')
  })

  it('reads the archived sessions folder when it is given', async () => {
    const archived = path.join(dir, 'codex', 'archived_sessions')
    put(path.join(archived, 'a.jsonl'), [count('2026-11-11T08:00:00Z', 10, 0, 1)])
    const r = await new UsageIndex().scan({
      claudeRoots: [claudeDir],
      codexRoots: [codexDir, archived],
      copilotRoots: [copilotDir],
      timeZone: WARSAW,
      now: NOW
    })
    expect(sumAll(r).input).toBe(10)
  })
})

const countTotal = (ts: string, input: number, output: number) => ({
  timestamp: ts,
  type: 'event_msg',
  payload: {
    type: 'token_count',
    info: { total_token_usage: { input_tokens: input, cached_input_tokens: 0, output_tokens: output } }
  }
})

describe('incremental reading', () => {
  const lines = [
    msg('a', '2026-11-10T10:00:00Z', usage(1, 2, 3, 4)),
    msg('b', '2026-11-10T23:30:00Z', usage(10, 20, 30, 40)),
    msg('c', '2026-11-11T08:00:00Z', usage(100, 200, 300, 400)),
    msg('d', '2026-11-11T09:00:00Z', usage(1000, 2000, 3000, 4000))
  ]

  it('gives the same totals as a full read when a file grows', async () => {
    const file = path.join(claudeDir, 'proj', 'grow.jsonl')
    const index = new UsageIndex()
    put(file, lines.slice(0, 2))
    const first = await scan(index)
    expect(sumAll(first).input).toBe(11)
    put(file, lines.slice(2), true)
    const grown = await scan(index)
    const full = await scan(new UsageIndex())
    expect(grown).toEqual(full)
    expect(sumAll(full)).toEqual({ input: 1111, output: 2222, cacheWrite: 3333, cacheRead: 4444 })
  })

  it('reads only the new bytes the second time', async () => {
    const file = path.join(claudeDir, 'proj', 'grow.jsonl')
    const index = new UsageIndex()
    put(file, lines.slice(0, 2))
    await scan(index)
    const state = must((index as unknown as { files: Map<string, { offset: number }> }).files.get(file))
    expect(state.offset).toBe(fs.statSync(file).size)
    const text = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(file, text.replace('"id":"a"', '"id":"Z"'))
    put(file, lines.slice(2, 3), true)
    const r = await scan(index)
    expect(sumAll(r).input).toBe(111)
  })

  it('waits for a line that is still being written', async () => {
    const file = path.join(claudeDir, 'proj', 'live.jsonl')
    const index = new UsageIndex()
    const whole = JSON.stringify(lines[2])
    put(file, [lines[0]])
    fs.appendFileSync(file, whole.slice(0, 40))
    touch(file)
    expect(sumAll(await scan(index)).input).toBe(1)
    fs.appendFileSync(file, whole.slice(40) + '\n')
    touch(file)
    expect(sumAll(await scan(index)).input).toBe(101)
    expect(await scan(index)).toEqual(await scan(new UsageIndex()))
  })

  it('counts a complete last line that has no newline yet', async () => {
    const file = path.join(claudeDir, 'proj', 'nonl.jsonl')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(lines[0]))
    touch(file)
    const index = new UsageIndex()
    expect(sumAll(await scan(index)).input).toBe(1)
    fs.appendFileSync(file, '\n' + JSON.stringify(lines[1]) + '\n')
    touch(file)
    expect(sumAll(await scan(index)).input).toBe(11)
  })

  it('follows Codex running totals across scans', async () => {
    const file = path.join(codexDir, 'r.jsonl')
    const rows = [
      countTotal('2026-11-10T08:00:00Z', 100, 10),
      countTotal('2026-11-10T09:00:00Z', 250, 30),
      countTotal('2026-11-11T09:00:00Z', 400, 50)
    ]
    const index = new UsageIndex()
    put(file, rows.slice(0, 1))
    await scan(index)
    put(file, rows.slice(1, 2), true)
    await scan(index)
    put(file, rows.slice(2), true)
    const grown = await scan(index)
    expect(grown).toEqual(await scan(new UsageIndex()))
    expect(day(grown, '2026-11-10').rows[0]).toMatchObject({ input: 250, output: 30 })
    expect(day(grown, '2026-11-11').rows[0]).toMatchObject({ input: 150, output: 20 })
  })

  it('rebuilds when a file is replaced by a shorter one or deleted', async () => {
    const a = path.join(claudeDir, 'proj', 'a.jsonl')
    const b = path.join(claudeDir, 'proj', 'b.jsonl')
    const index = new UsageIndex()
    put(a, lines.slice(0, 2))
    put(b, lines.slice(2, 3))
    expect(sumAll(await scan(index)).input).toBe(111)
    put(a, lines.slice(3, 4))
    expect(sumAll(await scan(index)).input).toBe(1100)
    fs.rmSync(b)
    expect(sumAll(await scan(index)).input).toBe(1000)
  })

  it('rebuilds when a file is rewritten with other content of the same size', async () => {
    const a = path.join(claudeDir, 'proj', 'a.jsonl')
    const index = new UsageIndex()
    put(a, [msg('a', '2026-11-11T08:00:00Z', usage(1, 0, 0, 0))])
    await scan(index)
    put(a, [msg('b', '2026-11-11T08:00:00Z', usage(2, 0, 0, 0))])
    fs.utimesSync(a, new Date(NOW + 5000), new Date(NOW + 5000))
    expect(sumAll(await scan(index)).input).toBe(2)
  })

  it('skips files that have not changed', async () => {
    const file = path.join(claudeDir, 'proj', 'a.jsonl')
    const index = new UsageIndex()
    put(file, lines.slice(0, 1))
    const first = await scan(index)
    expect(await scan(index)).toEqual(first)
  })
})

describe('folders', () => {
  const saved = { claude: process.env.CLAUDE_CONFIG_DIR, codex: process.env.CODEX_HOME }
  afterEach(() => {
    if (saved.claude === undefined) delete process.env.CLAUDE_CONFIG_DIR
    else process.env.CLAUDE_CONFIG_DIR = saved.claude
    if (saved.codex === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = saved.codex
  })

  it('honours CLAUDE_CONFIG_DIR and CODEX_HOME', () => {
    process.env.CLAUDE_CONFIG_DIR = '/x/claude'
    process.env.CODEX_HOME = '/x/codex'
    expect(claudeRoots()).toEqual([path.join('/x/claude', 'projects')])
    expect(codexRoots()).toEqual([path.join('/x/codex', 'sessions'), path.join('/x/codex', 'archived_sessions')])
  })

  it('falls back to the home folder', () => {
    delete process.env.CLAUDE_CONFIG_DIR
    delete process.env.CODEX_HOME
    expect(claudeRoots()).toEqual([path.join(os.homedir(), '.claude', 'projects')])
    expect(codexRoots()[0]).toBe(path.join(os.homedir(), '.codex', 'sessions'))
  })

  it('reports the folders it read and shows the home folder as ~', async () => {
    put(path.join(claudeDir, 'proj', 'a.jsonl'), [msg('a', '2026-11-11T08:00:00Z', usage(1, 1, 1, 1))])
    const elsewhere = vi.spyOn(os, 'homedir').mockReturnValue(path.join(dir, 'another-home'))
    const r = await scan()
    expect(must(r.sources.find((s) => s.agent === 'claude')).folders).toEqual([claudeDir])
    expect(r.sources.find((s) => s.agent === 'codex')).toBeUndefined()
    elsewhere.mockReturnValue(dir)
    const inHome = await scan(new UsageIndex())
    expect(must(inHome.sources.find((s) => s.agent === 'claude')).folders).toEqual([
      path.join('~', 'claude', 'projects')
    ])
    elsewhere.mockRestore()
  })

  it('leaves out an agent whose folder does not exist, so the board says no data', async () => {
    put(path.join(claudeDir, 'proj', 'a.jsonl'), [msg('a', '2026-11-11T08:00:00Z', usage(1, 1, 1, 1))])
    const r = await scan()
    expect(r.sources.map((s) => s.agent)).toEqual(['claude'])
    const coverage = buildCoverage(['claude', 'codex', 'copilot'], { records: { claude: 1 }, sources: r.sources })
    expect(coverage.map((c) => [c.agent, c.status])).toEqual([
      ['claude', 'measured'],
      ['codex', 'no-data'],
      ['copilot', 'no-data']
    ])
    const withheld = buildCoverage(['claude', 'codex', 'copilot'], {
      records: { claude: 1 },
      sources: r.sources,
      withheld: ['codex']
    })
    expect(withheld.map((c) => [c.agent, c.status])).toEqual([
      ['claude', 'measured'],
      ['codex', 'withheld'],
      ['copilot', 'no-data']
    ])
  })
})

const report = (): UsageReport => ({
  timeZone: WARSAW,
  sources: [],
  days: [
    {
      date: '2026-11-10',
      sessions: 1,
      rows: [{ agent: 'claude', model: 'm1', input: 1, output: 2, cacheWrite: 3, cacheRead: 1000 }]
    },
    {
      date: '2026-11-11',
      sessions: 2,
      rows: [
        { agent: 'claude', model: 'm1', input: 10, output: 20, cacheWrite: 30, cacheRead: 10_000 },
        { agent: 'claude', model: 'm2', input: 1, output: 1, cacheWrite: 1, cacheRead: 5 },
        { agent: 'codex', model: 'g1', input: 4, output: 4, cacheWrite: 0, cacheRead: 40 }
      ]
    }
  ]
})

describe('series by agent and by model', () => {
  it('groups by agent and leaves cache reads out unless asked', () => {
    const chart = buildSeries(report(), 'agent', DEFAULT_KINDS)
    expect(chart.series.map((s) => s.id)).toEqual(['claude', 'codex'])
    expect(chart.data[1][chart.series[0].key]).toBe(63)
    expect(chart.data[1][chart.series[1].key]).toBe(8)
    expect(chart.total).toBe(6 + 63 + 8)
    expect(buildSeries(report(), 'agent', [...DEFAULT_KINDS, 'cacheRead']).total).toBe(
      6 + 63 + 8 + 1000 + 10_000 + 5 + 40
    )
  })

  it('groups by model and folds the smallest models into one series', () => {
    const r = report()
    r.days[1].rows = Array.from({ length: 9 }, (_, i) => ({
      agent: 'claude' as const,
      model: `x${i}`,
      input: 100 - i,
      output: 0,
      cacheWrite: 0,
      cacheRead: 0
    }))
    const chart = buildSeries(r, 'model', DEFAULT_KINDS)
    expect(chart.series).toHaveLength(7)
    expect(chart.series[0].id).toBe('x0')
    expect(chart.series[6].id).toBe(OTHER_SERIES)
    const sum = chart.series.reduce((s, x) => s + (chart.data[1][x.key] as number), 0)
    expect(sum).toBe(100 + 99 + 98 + 97 + 96 + 95 + 94 + 93 + 92)
    expect(chart.total).toBe(sum + 6)
    expect(chart.data[0][chart.series[6].key]).toBe(6)
  })

  it('draws only series that have a value in the chosen kinds', () => {
    const chart = buildSeries(report(), 'model', ['cacheWrite'])
    expect(chart.series.map((s) => s.id)).toEqual(['m1', 'm2'])
  })
})
