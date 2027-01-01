/*
 * Tests for the cost estimate: the price table (dated entries with official URLs, explicit aliases), the cost of
 * known fixtures by kind to the cent (cache lifetimes, the long-context tier, end to end from session files), a model
 * with no price, Copilot premium requests, overrides and their reset, currency conversion (the user's rate and the
 * ECB reference rate) and formatting in Polish and English, the subscription label, budget alerts that fire once per
 * period, the CSV cost columns and the switch that turns cost off everywhere.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { UsageIndex } from '../src/main/services/usage'
import { trayMenuTemplate, type TrayMenuState } from '../src/main/tray-menu'
import {
  COST_PLACES,
  DEFAULT_COST,
  budgetAlerts,
  budgetUses,
  costLabel,
  costRate,
  costShown,
  effectivePrices,
  findPrice,
  formatMoney,
  modelKey,
  normalizeCost,
  parseEcb,
  requestUsd,
  rowCost,
  toCurrency
} from '@shared/cost'
import { LARGE_PROMPT_TOKENS } from '@shared/cost-estimate'
import { PRICES, PRICE_URL } from '@shared/prices'
import { boardCsv, groupBoard } from '@shared/usage'
import type { UsageBoardRow } from '@shared/types'

const nb = (s: string): string => s.replace(/[  ]/g, ' ')
const cents = (v: number): number => Math.round(v * 100) / 100
const noop = (): undefined => undefined
const price = (r: UsageBoardRow) => rowCost(r, r.agent, r.model, PRICES)
const spent = (day: number, month: number) => ({
  total: { day, month },
  claude: { day: 0, month: 0 },
  codex: { day: 0, month: 0 },
  copilot: { day: 0, month: 0 }
})
const claudeMsg = (id: string, input: number, read: number) => ({
  type: 'assistant',
  timestamp: '2026-11-11T09:00:00Z',
  sessionId: 'S',
  cwd: '/w/a',
  message: {
    id,
    model: 'claude-haiku-5-5',
    usage: {
      input_tokens: input,
      output_tokens: 1000,
      cache_creation_input_tokens: 10_000,
      cache_read_input_tokens: read,
      cache_creation: { ephemeral_5m_input_tokens: 4000, ephemeral_1h_input_tokens: 6000 }
    }
  }
})

describe('the price table', () => {
  it('dates every entry and links the official page of its provider', () => {
    for (const p of PRICES) {
      expect(p.checked).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(p.url).toBe(PRICE_URL[p.provider])
      expect(p.aliases.length).toBeGreaterThan(0)
      expect(p.input).toBeGreaterThan(0)
      expect(p.output).toBeGreaterThan(0)
    }
  })

  it('has unique ids and no alias in two entries', () => {
    const ids = PRICES.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    const aliases = PRICES.flatMap((p) => p.aliases)
    expect(new Set(aliases).size).toBe(aliases.length)
    for (const a of aliases) expect(modelKey(a)).toBe(a)
  })

  it('maps the names in session files through the explicit alias list', () => {
    const cases: Array<[string, string | undefined]> = [
      ['claude-opus-5-5', 'claude-opus-5-5'],
      ['claude-opus-5-6', 'claude-opus-5-6'],
      ['claude-sonnet-5-6', 'claude-sonnet-5-6'],
      ['claude-opus-5[1m]', 'claude-opus-5'],
      ['claude-sonnet-4-5-20250929', 'claude-sonnet-4-5'],
      ['claude-haiku-4-5-20251001', 'claude-haiku-4-5'],
      ['claude-opus-4-20250514', 'claude-opus-4'],
      ['Claude-Fable-5-2', 'claude-fable-5-2'],
      ['claude-sonnet-4.5', 'claude-sonnet-4-5'],
      ['gpt-5.6-luna', 'gpt-5.6-luna'],
      ['gpt-6-luna', 'gpt-6-luna'],
      ['gpt-5.3-codex', 'gpt-5.3-codex'],
      ['opus', undefined],
      ['claude-3-7-sonnet-20250219', undefined],
      ['gpt-5.6', undefined],
      ['unknown', undefined],
      ['us.anthropic.claude-opus-4-5-20251101-v1:0', undefined]
    ]
    expect(cases.map(([name]) => [name, findPrice(name, PRICES)?.id])).toEqual(cases)
  })
})

describe('the cost of a row', () => {
  it('prices each kind, with the 5 minute and 1 hour cache writes apart, to the cent', () => {
    const c = rowCost(
      { input: 1_000_000, output: 100_000, cacheWrite: 200_000, cacheRead: 2_000_000, write1h: 50_000 },
      'claude',
      'claude-opus-5-5',
      PRICES
    )
    expect(cents(c.input)).toBe(4)
    expect(cents(c.output)).toBe(2)
    expect(cents(c.cacheWrite)).toBe(1.15)
    expect(cents(c.cacheRead)).toBe(0.4)
    expect(cents(c.total)).toBe(7.55)
    expect(cents(c.saved)).toBe(7.6)
    expect(c.unpriced).toBe(0)
    expect(c.missing).toEqual([])
  })

  it('prices the part of a row over the long-context threshold at the long prices', () => {
    const c = rowCost(
      {
        input: 300_000,
        output: 10_000,
        cacheWrite: 0,
        cacheRead: 0,
        long: { input: 200_000, output: 5_000, cacheWrite: 0, cacheRead: 0 }
      },
      'claude',
      'claude-haiku-5-5',
      PRICES
    )
    expect(c.input).toBeCloseTo(0.01 + 0.1, 9)
    expect(c.output).toBeCloseTo(0.0025 + 0.0125, 9)
    expect(c.total).toBeCloseTo(0.125, 9)
  })

  it('gives no price for an unknown model, never a guess', () => {
    const c = rowCost({ input: 10, output: 20, cacheWrite: 0, cacheRead: 5 }, 'claude', 'claude-3-opus', PRICES)
    expect(c.total).toBe(0)
    expect(c.unpriced).toBe(35)
    expect(c.missing).toEqual(['claude-3-opus'])
  })

  it('leaves a kind with no listed price unpriced', () => {
    const c = rowCost({ input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 500 }, 'codex', 'gpt-5.5-pro', PRICES)
    expect(c.input).toBe(30)
    expect(c.unpriced).toBe(500)
  })

  it('bills Copilot by premium requests: included in the plan, or the price per request', () => {
    const row = { input: 1_000_000, output: 1_000_000, cacheWrite: 0, cacheRead: 0, premium: 12 }
    expect(rowCost(row, 'copilot', 'claude-sonnet-4.5', PRICES).total).toBe(0)
    expect(rowCost(row, 'copilot', 'claude-sonnet-4.5', PRICES, 0.04).total).toBeCloseTo(0.48, 9)
    expect(rowCost(row, 'copilot', 'claude-sonnet-4.5', PRICES).unpriced).toBe(0)
  })
})

describe('session files end to end', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-cost-'))
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('carries the 1 hour writes and the long-context part from Claude files to the price', async () => {
    const file = path.join(dir, 'p', 's.jsonl')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(
      file,
      [claudeMsg('a', 1000, 20_000), claudeMsg('b', 1000, 150_000)].map((l) => JSON.stringify(l) + '\n').join('')
    )
    const now = Date.parse('2026-11-11T12:00:00Z')
    fs.utimesSync(file, new Date(now), new Date(now))
    const data = await new UsageIndex().board({
      claudeRoots: [dir],
      codexRoots: [],
      copilotRoots: [],
      timeZone: 'UTC',
      now,
      days: 7
    })
    expect(data.rows).toHaveLength(1)
    const row = data.rows[0]
    expect(row.model).toBe('claude-haiku-5-5')
    expect(row.write1h).toBe(12_000)
    expect(row.long).toEqual({ input: 1000, output: 1000, cacheWrite: 10_000, cacheRead: 150_000 })
    expect(row.long1h).toBe(6000)
    const c = rowCost(row, 'claude', row.model, PRICES)
    const short = (1000 * 0.1 + 1000 * 0.5 + 4000 * 0.125 + 6000 * 0.2 + 20_000 * 0.01) / 1e6
    const long = (1000 * 0.5 + 1000 * 2.5 + 4000 * 0.625 + 6000 * 1 + 150_000 * 0.05) / 1e6
    expect(c.total).toBeCloseTo(short + long, 12)
  })
})

describe('overrides', () => {
  it('win over the shipped price, say which prices are the user’s, and reset to the shipped table', () => {
    const mine = effectivePrices([{ id: 'claude-opus-5-5', input: 3, longAbove: 500_000, longInput: 6 }])
    const opus = findPrice('claude-opus-5-5', mine)
    expect(opus?.input).toBe(3)
    expect(opus?.output).toBe(20)
    expect(opus?.user).toEqual(['input', 'longAbove', 'longInput'])
    expect(opus?.long).toEqual({ above: 500_000, input: 6, output: 20 })
    expect(
      rowCost({ input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 0 }, 'claude', 'claude-opus-5-5', mine).total
    ).toBe(3)
    const reset = effectivePrices([])
    expect(findPrice('claude-opus-5-5', reset)?.input).toBe(4)
    expect(findPrice('claude-opus-5-5', reset)?.user).toEqual([])
  })

  it('adds a model that the table does not have', () => {
    const mine = effectivePrices([
      {
        id: 'local-coder',
        added: true,
        name: 'Local coder',
        aliases: ['local-coder', 'Local-Coder-7B'],
        input: 1,
        output: 2
      }
    ])
    const entry = findPrice('local-coder-7b', mine)
    expect(entry?.name).toBe('Local coder')
    expect(entry?.added).toBe(true)
    expect(
      rowCost({ input: 1_000_000, output: 1_000_000, cacheWrite: 0, cacheRead: 0 }, 'codex', 'local-coder', mine).total
    ).toBe(3)
    expect(findPrice('local-coder', effectivePrices([]))).toBeUndefined()
  })

  it('drops overrides that are not well formed', () => {
    const cost = normalizeCost({ overrides: [{ id: '' }, { id: 'x', input: -1, output: 'a' }, 7] })
    expect(cost.overrides).toEqual([{ id: 'x' }])
  })
})

describe('currency', () => {
  it('keeps from how many tokens a prompt is large, with zero for off and the default for a damaged value', () => {
    expect(normalizeCost({}).largePrompt).toBe(LARGE_PROMPT_TOKENS)
    expect(normalizeCost({ largePrompt: 0 }).largePrompt).toBe(0)
    expect(normalizeCost({ largePrompt: 5000.4 }).largePrompt).toBe(5000)
    expect(normalizeCost({ largePrompt: 'x' }).largePrompt).toBe(LARGE_PROMPT_TOKENS)
    expect(normalizeCost({ largePrompt: -4 }).largePrompt).toBe(LARGE_PROMPT_TOKENS)
  })

  it('converts with the rate the user typed, or the ECB reference rate with its date', () => {
    const typed = normalizeCost({ currency: 'PLN', rate: 3.9 })
    expect(costRate(typed)).toEqual({ currency: 'PLN', rate: 3.9, source: 'user' })
    const ecb = normalizeCost({
      currency: 'PLN',
      rate: 3.9,
      ecb: true,
      ecbRates: { date: '2026-11-13', fetchedAt: 1, perEur: { USD: 1.1, PLN: 4.4 } }
    })
    expect(costRate(ecb)).toEqual({ currency: 'PLN', rate: 4, source: 'ecb', date: '2026-11-13' })
    const eur = normalizeCost({ ...ecb, currency: 'EUR' })
    expect(costRate(eur).rate).toBeCloseTo(1 / 1.1, 12)
    expect(toCurrency(2.5, costRate(ecb))).toBe(10)
    expect(costRate(DEFAULT_COST)).toEqual({ currency: 'USD', rate: 1, source: 'usd' })
  })

  it('takes typed amounts in the chosen currency', () => {
    expect(requestUsd(normalizeCost({ currency: 'PLN', rate: 4, copilotRequest: 0.16 }))).toBeCloseTo(0.04, 12)
  })

  it('formats in Polish and English, with "< 0.01" for tiny amounts when asked', () => {
    const pl = { currency: 'PLN', locale: 'pl-PL', decimals: 2, tiny: true }
    const en = { currency: 'USD', locale: 'en', decimals: 2, tiny: true }
    expect(nb(formatMoney(1234.5, pl))).toBe('1234,50 zł')
    expect(nb(formatMoney(12345.5, pl))).toBe('12 345,50 zł')
    expect(formatMoney(1234.5, en)).toBe('$1,234.50')
    expect(nb(formatMoney(0.004, pl))).toBe('< 0,01 zł')
    expect(formatMoney(0.004, en)).toBe('< $0.01')
    expect(formatMoney(0.004, { ...en, tiny: false })).toBe('$0.00')
    expect(formatMoney(0.004, { ...en, decimals: 3 })).toBe('$0.004')
    expect(formatMoney(0, en)).toBe('$0.00')
    expect(nb(formatMoney(2, { ...en, currency: 'EUR' }))).toBe('€2.00')
  })

  it('reads the ECB daily file', () => {
    const xml = `<gesmes:Envelope><Cube><Cube time='2026-11-13'><Cube currency='USD' rate='1.1052'/><Cube currency='PLN' rate='4.2510'/></Cube></Cube></gesmes:Envelope>`
    expect(parseEcb(xml)).toEqual({ date: '2026-11-13', perEur: { USD: 1.1052, PLN: 4.251 } })
    expect(parseEcb('<html>error</html>')).toBeUndefined()
  })
})

describe('subscriptions', () => {
  it('labels the cost of an agent on a plan as the API equivalent, and Copilot as included unless priced', () => {
    const cost = normalizeCost({ plans: { claude: { on: true, plan: 'Claude Max 5x', monthly: 100 } } })
    expect(costLabel('claude', cost)).toBe('api')
    expect(costLabel('codex', cost)).toBe('estimate')
    expect(costLabel('copilot', cost)).toBe('included')
    expect(costLabel('copilot', normalizeCost({ copilotRequest: 0.04 }))).toBe('estimate')
    expect(costLabel('', cost)).toBe('estimate')
  })
})

describe('budgets', () => {
  const budgets = normalizeCost({ budgets: { total: { daily: 10, monthly: 100 } } }).budgets

  it('fires 80% and 100% once per day or month, and never 80% after 100%', () => {
    const periods = { day: '2026-11-14', month: '2026-11' }
    const first = budgetAlerts(budgetUses(spent(8.5, 20), budgets), budgets, periods, new Set())
    expect(first.map((a) => a.key)).toEqual(['total:2026-11-14:80'])
    const fired = new Set(first.map((a) => a.key))
    expect(budgetAlerts(budgetUses(spent(9, 20), budgets), budgets, periods, fired)).toEqual([])
    const over = budgetAlerts(budgetUses(spent(12, 20), budgets), budgets, periods, fired)
    expect(over.map((a) => a.key)).toEqual(['total:2026-11-14:100'])
    for (const a of over) fired.add(a.key)
    expect(budgetAlerts(budgetUses(spent(15, 20), budgets), budgets, periods, fired)).toEqual([])
    const tomorrow = budgetAlerts(budgetUses(spent(8, 20), budgets), budgets, { ...periods, day: '2026-11-15' }, fired)
    expect(tomorrow.map((a) => a.key)).toEqual(['total:2026-11-15:80'])
  })

  it('respects the two switches and budgets that are not set', () => {
    const quiet = { ...budgets, notify80: false, notify100: false }
    const periods = { day: '2026-11-14', month: '2026-11' }
    expect(budgetAlerts(budgetUses(spent(50, 500), quiet), quiet, periods, new Set())).toEqual([])
    expect(budgetUses(spent(50, 500), DEFAULT_COST.budgets)).toEqual([])
  })
})

describe('the board and its CSV', () => {
  const rows: UsageBoardRow[] = [
    {
      date: '2026-11-11',
      agent: 'claude',
      model: 'claude-opus-5-5',
      project: '/w/a',
      projectName: 'a',
      input: 1_000_000,
      output: 0,
      cacheWrite: 0,
      cacheRead: 0
    },
    {
      date: '2026-11-11',
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      project: '/w/a',
      projectName: 'a',
      input: 0,
      output: 1_000_000,
      cacheWrite: 0,
      cacheRead: 0
    },
    {
      date: '2026-11-11',
      agent: 'codex',
      model: 'mystery',
      project: '/w/b',
      projectName: 'b',
      input: 10,
      output: 0,
      cacheWrite: 0,
      cacheRead: 0
    }
  ]
  const dims = { day: false, agent: true, model: false, project: false }

  it('sums the cost of the models of a line', () => {
    const lines = groupBoard(rows, dims, price)
    const claude = lines.find((l) => l.agent === 'claude')
    expect(claude?.cost?.total).toBe(14)
    expect(claude?.models).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5'])
    expect(lines.find((l) => l.agent === 'codex')?.cost?.missing).toEqual(['mystery'])
  })

  it('writes cost columns in the chosen currency, empty where there is no price', () => {
    const lines = groupBoard(rows, { ...dims, model: true }, price)
    const csv = boardCsv(lines, { ...dims, model: true }, ['input', 'output'], {
      currency: 'PLN',
      rate: 4,
      decimals: 2
    })
    const [head, ...body] = csv.replace('﻿', '').trim().split('\r\n')
    expect(head).toBe(
      'agent,model,input,output,cache_write,cache_read,total_input_plus_output,cost_input_pln,cost_output_pln,cost_cache_write_pln,cost_cache_read_pln,cost_premium_requests_pln,cost_total_pln'
    )
    expect(body).toContain('claude,claude-opus-5-5,1000000,0,0,0,1000000,16.00,0.00,0.00,0.00,0.00,16.00')
    expect(body).toContain('codex,mystery,10,0,,0,10,,,,,,')
  })

  it('writes no cost column when cost is off', () => {
    const csv = boardCsv(groupBoard(rows, dims), dims, ['input'])
    expect(csv).not.toContain('cost_')
  })
})

describe('turning cost off', () => {
  it('hides it in every place, and each place has its own switch', () => {
    const off = normalizeCost({ show: false })
    for (const place of COST_PLACES) expect(costShown(off, place)).toBe(false)
    for (const place of COST_PLACES) expect(costShown(DEFAULT_COST, place)).toBe(true)
    const noTray = normalizeCost({ places: { tray: false } })
    expect(COST_PLACES.filter((p) => costShown(noTray, p))).toEqual([
      'board',
      'chart',
      'dashboard',
      'toolbar',
      'status'
    ])
    expect(costShown(undefined, 'board')).toBe(false)
  })

  it('leaves the cost out of the tray menu when there is none to show', () => {
    const state: TrayMenuState = {
      counts: { working: 0, waiting: 0, done: 0 },
      inbox: [],
      openProjects: [],
      recentProjects: [],
      quietNotifications: true,
      networkOff: false,
      usageToday: 1500,
      canCheckUpdates: false
    }
    const actions = {
      show: noop,
      openInboxItem: noop,
      openProject: noop,
      setQuietNotifications: noop,
      setNetworkOff: noop,
      openSettings: noop,
      checkUpdates: noop
    }
    const labels = (s: TrayMenuState) =>
      trayMenuTemplate((t, ...a) => t.replace(/\{(\d)\}/g, (_, i) => String(a[Number(i)])), s, actions).map(
        (i) => i.label
      )
    expect(labels(state)).toContain('Dziś zużyto tokenów: 1.5 k')
    expect(labels({ ...state, costToday: '$0.42' })).toContain('Dziś zużyto tokenów: 1.5 k · szacunkowo $0.42')
  })
})
