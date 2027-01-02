/*
 * The cost estimate of token use: pure functions shared by the main process (tray, budgets), the renderer (board,
 * chart, dashboard, toolbar, Settings) and the tests. No Node and no DOM: only Intl and arithmetic.
 *
 * - modelKey and findPrice map a model name from a session file to an entry of the price table (prices.ts) through
 *   its explicit alias list; a name with no entry has no price, never a near match.
 * - effectivePrices lays the user's overrides over the shipped table: a changed field wins, an added model joins,
 *   and every entry says whether a price is the user's. Removing the overrides is the reset.
 * - rowCost prices one usage row by kind (input, output, cache write split into the provider's two lifetimes, cache
 *   read), with the long-context prices for the part of the row that came from requests over the threshold, and
 *   says what cache reads saved compared with plain input. Copilot CLI is billed by premium requests, not tokens:
 *   its tokens are never priced, its requests cost the price per request the user typed, or nothing when the plan
 *   includes them.
 * - costRate, toCurrency and formatMoney turn USD into the chosen currency with the user's rate or the European
 *   Central Bank's reference rate, and format it with Intl.NumberFormat in the interface language.
 * - costShown says whether cost is on for one place; costLabel names a cost an estimate, an "API equivalent" (the
 *   agent runs on a subscription) or "included in the plan" (Copilot without a request price); normalizeCost reads
 *   stored settings safely. Amounts the user types (budgets, plan prices, the Copilot request price) are in the
 *   chosen currency; requestUsd turns the request price back into USD for rowCost. `limits` switches the subscription
 *   limits in the title bar (shared/plan-limits.ts); `brake` pauses automatic Claude starts when those limits run low
 *   (shared/limit-brake.ts).
 *   `largePrompt` is the number of tokens from which the message field warns about a prompt (cost-estimate.ts), 0 is off.
 * - budgetAlerts says which 80% and 100% budget alerts are due, each once per day or month.
 * - parseEcb reads the ECB daily reference rates XML.
 */
import type { UsageAgent, UsageCounts, UsageCost, UsageExtra } from './types'
import { LARGE_PROMPT_TOKENS } from './cost-estimate'
import { PRICES, type ModelPrice, type PriceProvider, type TierPrice } from './prices'

export type CostPlace = 'board' | 'chart' | 'dashboard' | 'toolbar' | 'status' | 'tray'
export const COST_PLACES: CostPlace[] = ['board', 'chart', 'dashboard', 'toolbar', 'status', 'tray']
export const COST_AGENTS: UsageAgent[] = ['claude', 'codex', 'copilot']
export const COMMON_CURRENCIES = ['USD', 'EUR', 'PLN', 'GBP', 'CHF', 'CZK', 'SEK', 'NOK', 'DKK', 'JPY', 'CAD', 'AUD']
export const MAX_DECIMALS = 4

export interface CostPlan {
  on: boolean
  plan: string
  monthly: number
}

export interface CostBudget {
  daily: number
  monthly: number
}

export interface PriceOverride {
  id: string
  added?: boolean
  name?: string
  provider?: PriceProvider
  aliases?: string[]
  input?: number
  output?: number
  cacheRead?: number
  write?: number
  writeLong?: number
  longAbove?: number
  longInput?: number
  longOutput?: number
  longCacheRead?: number
  longWrite?: number
  longWriteLong?: number
}

export interface EcbRates {
  date: string
  fetchedAt: number
  perEur: Record<string, number>
}

export interface CostSettings {
  show: boolean
  places: Record<CostPlace, boolean>
  currency: string
  rate: number
  ecb: boolean
  ecbRates?: EcbRates
  decimals: number
  tiny: boolean
  plans: Record<UsageAgent, CostPlan>
  limits: boolean
  brake: boolean
  largePrompt: number
  copilotRequest: number
  budgets: {
    total: CostBudget
    agents: Record<UsageAgent, CostBudget>
    notify80: boolean
    notify100: boolean
  }
  overrides: PriceOverride[]
}

const noBudget = (): CostBudget => ({ daily: 0, monthly: 0 })
const noPlan = (): CostPlan => ({ on: false, plan: '', monthly: 0 })

export const DEFAULT_COST: CostSettings = {
  show: true,
  places: { board: true, chart: true, dashboard: true, toolbar: true, status: true, tray: true },
  currency: 'USD',
  rate: 1,
  ecb: false,
  decimals: 2,
  tiny: true,
  plans: { claude: noPlan(), codex: noPlan(), copilot: noPlan() },
  limits: true,
  brake: true,
  largePrompt: LARGE_PROMPT_TOKENS,
  copilotRequest: 0,
  budgets: {
    total: noBudget(),
    agents: { claude: noBudget(), codex: noBudget(), copilot: noBudget() },
    notify80: true,
    notify100: true
  },
  overrides: []
}

export const PLAN_NAMES: Record<UsageAgent, string[]> = {
  claude: ['Claude Pro', 'Claude Max 5x', 'Claude Max 20x', 'Claude Team', 'Claude Enterprise'],
  codex: ['ChatGPT Plus', 'ChatGPT Pro', 'ChatGPT Business', 'ChatGPT Enterprise'],
  copilot: ['Copilot Pro', 'Copilot Pro+', 'Copilot Business', 'Copilot Enterprise']
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const amount = (v: unknown, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback
const price = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined

export const isCurrencyCode = (code: unknown): code is string => typeof code === 'string' && /^[A-Z]{3}$/.test(code)

function normalizeOverride(v: unknown): PriceOverride | undefined {
  const raw = obj(v)
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (!id) return undefined
  const out: PriceOverride = { id }
  if (raw.added === true) out.added = true
  if (typeof raw.name === 'string' && raw.name.trim()) out.name = raw.name.trim()
  if (raw.provider === 'anthropic' || raw.provider === 'openai') out.provider = raw.provider
  if (Array.isArray(raw.aliases)) {
    const list = [...new Set(raw.aliases.filter((a): a is string => typeof a === 'string').map(modelKey))]
    out.aliases = list.filter(Boolean)
  }
  const keys = [
    'input',
    'output',
    'cacheRead',
    'write',
    'writeLong',
    'longAbove',
    'longInput',
    'longOutput',
    'longCacheRead',
    'longWrite',
    'longWriteLong'
  ] as const
  for (const key of keys) {
    const p = price(raw[key])
    if (p !== undefined) out[key] = p
  }
  return out
}

export function normalizeCost(value: unknown): CostSettings {
  const raw = obj(value)
  const places = obj(raw.places)
  const plans = obj(raw.plans)
  const budgets = obj(raw.budgets)
  const agents = obj(budgets.agents)
  const budget = (v: unknown): CostBudget => ({ daily: amount(obj(v).daily), monthly: amount(obj(v).monthly) })
  const plan = (v: unknown): CostPlan => {
    const p = obj(v)
    return {
      on: p.on === true,
      plan: typeof p.plan === 'string' ? p.plan.slice(0, 60) : '',
      monthly: amount(p.monthly)
    }
  }
  const ecbRaw = obj(raw.ecbRates)
  const perEur = Object.fromEntries(
    Object.entries(obj(ecbRaw.perEur)).filter(([k, v]) => isCurrencyCode(k) && typeof v === 'number' && v > 0)
  ) as Record<string, number>
  const decimals = typeof raw.decimals === 'number' ? Math.round(raw.decimals) : DEFAULT_COST.decimals
  const overrides = Array.isArray(raw.overrides)
    ? raw.overrides.map(normalizeOverride).filter((o): o is PriceOverride => Boolean(o))
    : []
  return {
    show: raw.show !== false,
    places: Object.fromEntries(COST_PLACES.map((p) => [p, places[p] !== false])) as Record<CostPlace, boolean>,
    currency: isCurrencyCode(raw.currency) ? raw.currency : 'USD',
    rate: typeof raw.rate === 'number' && raw.rate > 0 && Number.isFinite(raw.rate) ? raw.rate : 1,
    ecb: raw.ecb === true,
    ...(typeof ecbRaw.date === 'string' && Object.keys(perEur).length
      ? { ecbRates: { date: ecbRaw.date, fetchedAt: amount(ecbRaw.fetchedAt), perEur } }
      : {}),
    decimals: Math.min(MAX_DECIMALS, Math.max(0, Number.isFinite(decimals) ? decimals : 2)),
    tiny: raw.tiny !== false,
    plans: { claude: plan(plans.claude), codex: plan(plans.codex), copilot: plan(plans.copilot) },
    limits: raw.limits !== false,
    brake: raw.brake !== false,
    largePrompt: Math.round(amount(raw.largePrompt, DEFAULT_COST.largePrompt)),
    copilotRequest: amount(raw.copilotRequest),
    budgets: {
      total: budget(budgets.total),
      agents: { claude: budget(agents.claude), codex: budget(agents.codex), copilot: budget(agents.copilot) },
      notify80: budgets.notify80 !== false,
      notify100: budgets.notify100 !== false
    },
    overrides
  }
}

export const costShown = (cost: CostSettings | undefined, place: CostPlace): boolean =>
  Boolean(cost && cost.show && cost.places[place])

export type CostLabel = 'estimate' | 'api' | 'included'

export function costLabel(agent: string, cost: CostSettings): CostLabel {
  if (agent === 'copilot' && !(cost.copilotRequest > 0)) return 'included'
  if (agent && cost.plans[agent as UsageAgent]?.on) return 'api'
  return 'estimate'
}

export const requestUsd = (cost: CostSettings): number => fromCurrency(cost.copilotRequest, costRate(cost))

function withoutBracketSuffix(name: string): string {
  if (!name.endsWith(']')) return name
  const previous = name.lastIndexOf(']', name.length - 2)
  const open = name.indexOf('[', previous + 1)
  return open < 0 || open >= name.length - 1 ? name : name.slice(0, open)
}

export const modelKey = (name: string): string => withoutBracketSuffix(name.trim().toLowerCase()).replace(/-\d{8}$/, '')

export interface PricedModel extends ModelPrice {
  user: string[]
  added: boolean
}

const FIELDS = ['input', 'output', 'cacheRead', 'write', 'writeLong'] as const
const LONG_FIELDS = {
  longInput: 'input',
  longOutput: 'output',
  longCacheRead: 'cacheRead',
  longWrite: 'write',
  longWriteLong: 'writeLong'
} as const

function applyOverride(base: ModelPrice, o: PriceOverride, added: boolean): PricedModel {
  const user: string[] = []
  const next: PricedModel = { ...base, aliases: [...base.aliases], user, added }
  if (o.name && o.name !== base.name) next.name = o.name
  if (o.provider && o.provider !== base.provider) next.provider = o.provider
  if (o.aliases && o.aliases.join() !== base.aliases.join()) {
    next.aliases = o.aliases
    user.push('aliases')
  }
  for (const f of FIELDS)
    if (o[f] !== undefined && o[f] !== base[f]) {
      next[f] = o[f]
      user.push(f)
    }
  const longKeys = Object.keys(LONG_FIELDS) as Array<keyof typeof LONG_FIELDS>
  if (o.longAbove !== undefined || longKeys.some((k) => o[k] !== undefined)) {
    const long: TierPrice & { above: number } = base.long
      ? { ...base.long }
      : { above: 0, input: next.input, output: next.output }
    if (o.longAbove !== undefined && o.longAbove !== base.long?.above) {
      long.above = o.longAbove
      user.push('longAbove')
    }
    for (const k of longKeys) {
      const f = LONG_FIELDS[k]
      if (o[k] !== undefined && o[k] !== base.long?.[f]) {
        long[f] = o[k]
        user.push(k)
      }
    }
    next.long = long.above > 0 ? long : undefined
  }
  return next
}

export function effectivePrices(overrides: readonly PriceOverride[] = [], shipped = PRICES): PricedModel[] {
  const byId = new Map(overrides.map((o) => [o.id, o]))
  const out: PricedModel[] = []
  for (const base of shipped) {
    const o = byId.get(base.id)
    out.push(o ? applyOverride(base, o, false) : { ...base, user: [], added: false })
  }
  const known = new Set(shipped.map((p) => p.id))
  for (const o of overrides) {
    if (known.has(o.id) || !o.added) continue
    const base: ModelPrice = {
      id: o.id,
      provider: o.provider || 'anthropic',
      name: o.name || o.id,
      aliases: o.aliases?.length ? o.aliases.map(modelKey) : [modelKey(o.id)],
      input: o.input ?? 0,
      output: o.output ?? 0,
      checked: '',
      url: ''
    }
    out.push(applyOverride(base, { ...o, aliases: undefined }, true))
  }
  return out
}

const indexes = new WeakMap<readonly ModelPrice[], Map<string, ModelPrice>>()

export function findPrice<T extends ModelPrice>(model: string, table: readonly T[]): T | undefined {
  let index = indexes.get(table)
  if (!index) {
    index = new Map()
    for (const entry of table.toReversed()) for (const alias of entry.aliases) index.set(alias, entry)
    for (const entry of table as ReadonlyArray<ModelPrice & Partial<PricedModel>>)
      if (entry.user?.length || entry.added) for (const a of entry.aliases) index.set(a, entry)
    indexes.set(table, index)
  }
  return index.get(modelKey(model)) as T | undefined
}

export const longAbove = (model: string, table: readonly ModelPrice[]): number | undefined =>
  findPrice(model, table)?.long?.above

export const emptyCost = (): UsageCost => ({
  input: 0,
  output: 0,
  cacheWrite: 0,
  cacheRead: 0,
  requests: 0,
  total: 0,
  saved: 0,
  unpriced: 0,
  premium: 0,
  missing: []
})

export function addCost(into: UsageCost, from: UsageCost): UsageCost {
  into.input += from.input
  into.output += from.output
  into.cacheWrite += from.cacheWrite
  into.cacheRead += from.cacheRead
  into.requests += from.requests
  into.total += from.total
  into.saved += from.saved
  into.unpriced += from.unpriced
  into.premium += from.premium
  for (const m of from.missing) if (!into.missing.includes(m)) into.missing.push(m)
  return into
}

const M = 1_000_000

function priceTier(counts: UsageCounts, write1h: number, tier: TierPrice, out: UsageCost, sign: number): void {
  const add = (kind: 'input' | 'output' | 'cacheRead', n: number, p: number | undefined): void => {
    if (!n) return
    if (p === undefined) out.unpriced += sign * n
    else out[kind] += (sign * n * p) / M
  }
  add('input', counts.input, tier.input)
  add('output', counts.output, tier.output)
  add('cacheRead', counts.cacheRead, tier.cacheRead)
  const long1h = Math.min(write1h, counts.cacheWrite)
  const short = counts.cacheWrite - long1h
  const writes: Array<[number, number | undefined]> = [
    [short, tier.write],
    [long1h, tier.writeLong]
  ]
  for (const [n, p] of writes) {
    if (!n) continue
    if (p === undefined) out.unpriced += sign * n
    else out.cacheWrite += (sign * n * p) / M
  }
  if (counts.cacheRead && tier.cacheRead !== undefined)
    out.saved += (sign * counts.cacheRead * (tier.input - tier.cacheRead)) / M
}

export function rowCost(
  row: UsageCounts & UsageExtra,
  agent: UsageAgent,
  model: string,
  table: readonly ModelPrice[],
  copilotRequest = 0
): UsageCost {
  const out = emptyCost()
  if (agent === 'copilot') {
    out.premium = row.premium || 0
    out.requests = out.premium * copilotRequest
    out.total = out.requests
    return out
  }
  const entry = findPrice(model, table)
  const tokens = row.input + row.output + row.cacheWrite + row.cacheRead
  if (!entry) {
    out.unpriced = tokens
    if (tokens) out.missing.push(model)
    return out
  }
  const long = row.long && entry.long ? row.long : undefined
  priceTier(row, row.write1h || 0, entry, out, 1)
  if (long && entry.long) {
    priceTier(long, row.long1h || 0, entry, out, -1)
    priceTier(long, row.long1h || 0, entry.long, out, 1)
  }
  out.total = out.input + out.output + out.cacheWrite + out.cacheRead
  if (out.unpriced && !out.missing.includes(model)) out.missing.push(model)
  return out
}

export interface CostRate {
  currency: string
  rate: number
  source: 'usd' | 'user' | 'ecb'
  date?: string
}

export function costRate(cost: CostSettings): CostRate {
  if (cost.currency === 'USD') return { currency: 'USD', rate: 1, source: 'usd' }
  const rates = cost.ecbRates?.perEur
  if (cost.ecb && rates?.USD) {
    const perEur = cost.currency === 'EUR' ? 1 : rates[cost.currency]
    if (perEur) return { currency: cost.currency, rate: perEur / rates.USD, source: 'ecb', date: cost.ecbRates?.date }
  }
  return { currency: cost.currency, rate: cost.rate > 0 ? cost.rate : 1, source: 'user' }
}

export const toCurrency = (usd: number, rate: CostRate): number => usd * rate.rate
export const fromCurrency = (value: number, rate: CostRate): number => (rate.rate > 0 ? value / rate.rate : value)

const moneyFormats = new Map<string, Intl.NumberFormat>()

function moneyFormat(locale: string, currency: string, decimals: number): Intl.NumberFormat {
  const key = `${locale}|${currency}|${decimals}`
  let fmt = moneyFormats.get(key)
  if (!fmt) {
    try {
      fmt = new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
      })
    } catch {
      fmt = new Intl.NumberFormat('en', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
      })
    }
    moneyFormats.set(key, fmt)
  }
  return fmt
}

export interface MoneyOptions {
  currency: string
  locale: string
  decimals: number
  tiny: boolean
}

export function formatMoney(value: number, o: MoneyOptions): string {
  const fmt = moneyFormat(o.locale, o.currency, o.decimals)
  const step = 10 ** -o.decimals
  if (o.tiny && value > 0 && value < step) return `< ${fmt.format(step)}`
  return fmt.format(value)
}

export const formatUsdPrice = (value: number, locale: string): string =>
  new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 4 }).format(value)

export type BudgetScope = 'total' | UsageAgent
export type BudgetPeriod = 'day' | 'month'

export interface BudgetUse {
  scope: BudgetScope
  period: BudgetPeriod
  spent: number
  limit: number
  share: number
}

export function budgetUses(
  spent: Record<BudgetScope, { day: number; month: number }>,
  budgets: CostSettings['budgets']
): BudgetUse[] {
  const out: BudgetUse[] = []
  const scopes: BudgetScope[] = ['total', ...COST_AGENTS]
  for (const scope of scopes) {
    const b = scope === 'total' ? budgets.total : budgets.agents[scope]
    const s = spent[scope]
    if (!b || !s) continue
    if (b.daily > 0) out.push({ scope, period: 'day', spent: s.day, limit: b.daily, share: s.day / b.daily })
    if (b.monthly > 0)
      out.push({ scope, period: 'month', spent: s.month, limit: b.monthly, share: s.month / b.monthly })
  }
  return out
}

export interface BudgetAlert extends BudgetUse {
  level: 80 | 100
  key: string
}

export function budgetAlerts(
  uses: readonly BudgetUse[],
  budgets: Pick<CostSettings['budgets'], 'notify80' | 'notify100'>,
  periods: { day: string; month: string },
  fired: ReadonlySet<string>
): BudgetAlert[] {
  const out: BudgetAlert[] = []
  for (const use of uses) {
    const level: 80 | 100 | undefined =
      use.share >= 1 && budgets.notify100 ? 100 : use.share >= 0.8 && budgets.notify80 ? 80 : undefined
    if (!level) continue
    const key = `${use.scope}:${periods[use.period]}:${level}`
    if (fired.has(key)) continue
    if (level === 80 && fired.has(`${use.scope}:${periods[use.period]}:100`)) continue
    out.push({ ...use, level, key })
  }
  return out
}

export function parseEcb(xml: string): { date: string; perEur: Record<string, number> } | undefined {
  const date = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1]
  if (!date) return undefined
  const perEur: Record<string, number> = {}
  for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) {
    const rate = Number(m[2])
    if (rate > 0) perEur[m[1]] = rate
  }
  return perEur.USD ? { date, perEur } : undefined
}
