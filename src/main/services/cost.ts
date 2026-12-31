/*
 * The cost side of the main process: the price table in force, the cost of today and of this month, the budget
 * notifications and the optional daily rate of the European Central Bank.
 *
 * - currentPrices is the shipped table with the user's overrides from Settings, rebuilt only when they change.
 * - costSummary prices the use of this calendar month (a reader of its own, at most 31 days, kept for a minute and
 *   never past midnight) per agent and in total, in USD. It reads only the agents whose history the person allowed.
 *   A call made while a scan for other prices runs waits for it and prices again, so it never gets the answer for the
 *   old prices. Nothing runs on its own: the dashboard asks for it, and the tray asks after one of its own changes,
 *   only when a budget is set.
 * - dayUse gives the tokens and the cost of today from the report the dashboard already keeps (usage.ts), so the tray
 *   and the status bar show the same number. It never asks for consent and gives nothing for a day without use.
 * - checkBudgets raises one system notification per budget, threshold (80% and 100%, each switchable) and day or
 *   month; what was raised is remembered in budget-alerts.json so a restart does not repeat it. It never blocks.
 * - refreshEcbRates reads eurofxref-daily.xml (free, no key) through the network switch, at most every 12 hours and
 *   only while the option is on, and keeps the rates with their date in Settings.
 */
import { Notification } from 'electron'
import type { HarnessUse } from '@shared/harness'
import type { CostSummary, CostTotals, Settings, UsageAgent } from '@shared/types'
import {
  COST_AGENTS,
  addCost,
  budgetAlerts,
  budgetUses,
  costRate,
  effectivePrices,
  emptyCost,
  formatMoney,
  parseEcb,
  requestUsd,
  rowCost,
  toCurrency,
  type BudgetScope,
  type PricedModel
} from '@shared/cost'
import { usageRootsFor } from '@shared/history-consent'
import { DEFAULT_KINDS, localDay, sumKinds } from '@shared/usage'
import { emit } from '../bus'
import { readJson, writeJson } from '../store'
import { getHistoryConsent } from './history-consent'
import { netFetch } from './network'
import { getSettings, setSettings } from './settings'
import { mt, uiLanguage } from './ui-language'
import { UsageIndex, usageReport } from './usage'

export const ECB_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml'
const ECB_FRESH_MS = 12 * 3_600_000
const SUMMARY_TTL_MS = 60_000
const IDLE_MS = 5 * 60_000

let pricesKey = ''
let prices: PricedModel[] = effectivePrices()

export function currentPrices(settings: Settings = getSettings()): PricedModel[] {
  const key = JSON.stringify(settings.cost.overrides)
  if (key !== pricesKey) {
    pricesKey = key
    prices = effectivePrices(settings.cost.overrides)
  }
  return prices
}

const monthIndex = new UsageIndex()
let summary: { at: number; key: string; value: CostSummary } | undefined
let inflight: { key: string; value: Promise<CostSummary> } | undefined
let idle: NodeJS.Timeout | undefined

const totals = (): CostTotals => ({ today: emptyCost(), month: emptyCost() })

export async function costSummary(now = Date.now()): Promise<CostSummary> {
  const settings = getSettings()
  const table = currentPrices(settings)
  const day = localDay(now)
  const roots = usageRootsFor(getHistoryConsent())
  const key = `${day}|${pricesKey}|${requestUsd(settings.cost)}|${JSON.stringify(roots)}`
  if (summary && summary.key === key && now - summary.at < SUMMARY_TTL_MS) return summary.value
  if (inflight?.key === key) return inflight.value
  const previous = inflight?.value
  const value = (async () => {
    await previous?.catch(() => undefined)
    const month = day.slice(0, 7)
    const report = await monthIndex.scan({ days: Number(day.slice(8, 10)), now, prices: table, ...roots })
    const out: CostSummary = {
      day,
      month,
      total: totals(),
      agents: { claude: totals(), codex: totals(), copilot: totals() }
    }
    for (const d of report.days) {
      if (!d.date.startsWith(month)) continue
      for (const row of d.rows) {
        const c = rowCost(row, row.agent, row.model, table, requestUsd(settings.cost))
        addCost(out.agents[row.agent].month, c)
        addCost(out.total.month, c)
        if (d.date === day) {
          addCost(out.agents[row.agent].today, c)
          addCost(out.total.today, c)
        }
      }
    }
    summary = { at: Date.now(), key, value: out }
    clearTimeout(idle)
    idle = setTimeout(() => monthIndex.release(), IDLE_MS)
    idle.unref()
    return out
  })().finally(() => {
    if (inflight?.value === value) inflight = undefined
  })
  inflight = { key, value }
  return value
}

export async function dayUse(now = Date.now()): Promise<HarnessUse | undefined> {
  const table = currentPrices()
  const perRequest = requestUsd(getSettings().cost)
  const report = await usageReport(table, usageRootsFor(getHistoryConsent()))
  const today = report.days.find((d) => d.date === localDay(now, report.timeZone))
  if (!today) return undefined
  const tokens = today.rows.reduce((sum, row) => sum + sumKinds(row, DEFAULT_KINDS), 0)
  const cost = emptyCost()
  for (const row of today.rows) addCost(cost, rowCost(row, row.agent, row.model, table, perRequest))
  return tokens > 0 || cost.total > 0 ? { tokens, usd: cost.total, unpriced: cost.unpriced } : undefined
}

const ALERTS_FILE = 'budget-alerts'

const hasBudget = (settings: Settings): boolean => {
  const b = settings.cost.budgets
  return [b.total, ...COST_AGENTS.map((a) => b.agents[a])].some((x) => x.daily > 0 || x.monthly > 0)
}

const scopeName = (scope: BudgetScope): string =>
  scope === 'total'
    ? mt('wszyscy agenci')
    : ({ claude: 'Claude Code', codex: 'Codex', copilot: 'Copilot CLI' } as Record<UsageAgent, string>)[scope]

export async function checkBudgets(): Promise<void> {
  const settings = getSettings()
  if (!settings.cost.show || !hasBudget(settings)) return
  const s = await costSummary()
  const rate = costRate(settings.cost)
  const spent = (t: CostTotals) => ({ day: toCurrency(t.today.total, rate), month: toCurrency(t.month.total, rate) })
  const uses = budgetUses(
    {
      total: spent(s.total),
      claude: spent(s.agents.claude),
      codex: spent(s.agents.codex),
      copilot: spent(s.agents.copilot)
    },
    settings.cost.budgets
  )
  const stored = readJson<string[]>(ALERTS_FILE, [])
  const keep = stored.filter((k) => k.includes(`:${s.day}:`) || k.includes(`:${s.month}:`))
  const fired = new Set(keep)
  const due = budgetAlerts(uses, settings.cost.budgets, { day: s.day, month: s.month }, fired)
  if (!due.length) {
    if (keep.length !== stored.length) writeJson(ALERTS_FILE, keep)
    return
  }
  const money = (v: number) =>
    formatMoney(v, {
      currency: rate.currency,
      locale: uiLanguage() === 'pl' ? 'pl-PL' : uiLanguage(),
      decimals: 2,
      tiny: false
    })
  for (const a of due) {
    fired.add(a.key)
    if (!settings.notifications || !Notification.isSupported()) continue
    const title =
      a.level === 100 ? mt('Budżet przekroczony: {0}', scopeName(a.scope)) : mt('80% budżetu: {0}', scopeName(a.scope))
    const body =
      a.period === 'day'
        ? mt('Dziś: {0} z {1} (szacunek).', money(a.spent), money(a.limit))
        : mt('W tym miesiącu: {0} z {1} (szacunek).', money(a.spent), money(a.limit))
    new Notification({ title, body, silent: !settings.quiet.sound }).show()
  }
  writeJson(ALERTS_FILE, [...fired])
}

let ecbBusy: Promise<Settings> | undefined

export function refreshEcbRates(force = false): Promise<Settings> {
  const settings = getSettings()
  const cost = settings.cost
  if (!cost.ecb) return Promise.resolve(settings)
  if (!force && cost.ecbRates && Date.now() - cost.ecbRates.fetchedAt < ECB_FRESH_MS) return Promise.resolve(settings)
  ecbBusy ??= (async () => {
    const response = await netFetch('ecb-rates', ECB_URL)
    if (!response.ok) throw new Error('Kursy EBC: serwer nie dał pliku z kursami.')
    const parsed = parseEcb(await response.text())
    if (!parsed) throw new Error('Kursy EBC: nie udało się odczytać pliku z kursami.')
    const next = setSettings({ cost: { ...getSettings().cost, ecbRates: { ...parsed, fetchedAt: Date.now() } } })
    emit('settings:changed', next)
    return next
  })().finally(() => {
    ecbBusy = undefined
  })
  return ecbBusy
}
