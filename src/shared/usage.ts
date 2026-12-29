/*
 * Pure helpers for the token chart, shared by the main process (which cuts local days) and the renderer
 * (which turns a usage report into chart series). No Node and no DOM: only Intl and plain arithmetic.
 *
 * - localDay: the calendar day of a moment in a time zone (the user's own zone by default).
 * - lastDays: the run of calendar days that ends on a given day, safe across daylight saving changes.
 * - buildSeries: sums the chosen token kinds of a report into series grouped by kind, agent or model.
 * - sumKinds, totalsByKind: sums that always name the kinds they include; cache reads are never added unasked.
 *
 * The usage board uses the rest:
 * - projectOf: names the project a session folder belongs to, from the projects the app knows.
 * - groupBoard, boardTotals: cut the per day, agent and project rows by the dimensions that are switched on.
 * - buildCoverage: says, for every agent the app knows, whether its files gave measurements, gave none in
 *   this period, carry no usage numbers at all ("no data"), or were not read because consent was withheld; a
 *   missing source is never turned into a zero.
 * - UNMEASURED: kinds an agent does not report, which the board shows as a dash and the CSV leaves empty.
 * - boardCsv: the visible table as CSV, with a total column whose name lists the kinds it sums, and the estimated cost
 *   by kind in the chosen currency when cost is shown (an empty cell where a part has no price).
 * - addUsage sums the counts with the detail pricing needs (writes to the longer cache, the long-context part,
 *   Copilot premium requests); groupBoard sums the cost of each line when it is given a pricing function, and
 *   buildSeries can chart a measure other than tokens (the cost by kind).
 */
import type {
  AgentId,
  UsageCost,
  UsageExtra,
  UsageAgent,
  UsageBoardRow,
  UsageCounts,
  UsageCoverage,
  UsageReport,
  UsageRow,
  UsageSource
} from './types'

export type UsageKind = keyof UsageCounts
export type UsageGroup = 'kind' | 'agent' | 'model'

export const USAGE_KINDS: UsageKind[] = ['input', 'output', 'cacheWrite', 'cacheRead']
export const DEFAULT_KINDS: UsageKind[] = ['input', 'output', 'cacheWrite']
export const USAGE_AGENTS: UsageAgent[] = ['claude', 'codex', 'copilot']
export const UNMEASURED: Partial<Record<UsageAgent, UsageKind[]>> = { codex: ['cacheWrite'] }
export const BOARD_PERIODS = [7, 14, 30] as const
export const DEFAULT_PERIOD = 14
export const MAX_MODEL_SERIES = 6
export const OTHER_SERIES = '*other'

export const emptyCounts = (): UsageCounts => ({ input: 0, output: 0, cacheWrite: 0, cacheRead: 0 })

export function addCounts(into: UsageCounts, from: UsageCounts): UsageCounts {
  for (const kind of USAGE_KINDS) into[kind] += from[kind] || 0
  return into
}

export function addUsage<T extends UsageCounts & UsageExtra>(into: T, from: UsageCounts & UsageExtra): T {
  addCounts(into, from)
  if (from.write1h) into.write1h = (into.write1h || 0) + from.write1h
  if (from.long1h) into.long1h = (into.long1h || 0) + from.long1h
  if (from.premium) into.premium = (into.premium || 0) + from.premium
  if (from.long) into.long = addCounts(into.long || emptyCounts(), from.long)
  return into
}

export const sumKinds = (counts: UsageCounts, kinds: readonly UsageKind[]): number =>
  kinds.reduce((sum, kind) => sum + (counts[kind] || 0), 0)

export const zoneName = (timeZone?: string): string =>
  timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

const formatters = new Map<string, Intl.DateTimeFormat>()

export function localDay(ms: number, timeZone?: string): string {
  const zone = zoneName(timeZone)
  let fmt = formatters.get(zone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
    formatters.set(zone, fmt)
  }
  const parts = fmt.formatToParts(new Date(ms))
  const part = (type: string): string => parts.find((p) => p.type === type)?.value || '00'
  return `${part('year')}-${part('month')}-${part('day')}`
}

export function lastDays(count: number, today: string): string[] {
  const [y, m, d] = today.split('-').map(Number)
  const out: string[] = []
  for (let i = count - 1; i >= 0; i--) out.push(new Date(Date.UTC(y, m - 1, d - i)).toISOString().slice(0, 10))
  return out
}

export interface UsageSeries {
  key: string
  id: string
}

export interface UsageChart {
  series: UsageSeries[]
  data: Array<Record<string, number | string>>
  total: number
}

const groupId = (row: UsageRow, group: 'agent' | 'model'): string => (group === 'agent' ? row.agent : row.model)

export function buildSeries(
  report: UsageReport,
  group: UsageGroup,
  kinds: readonly UsageKind[],
  measure: (row: UsageRow) => UsageCounts = (row) => row
): UsageChart {
  let ids: string[]
  let valueOf: (row: UsageRow, id: string) => number
  const measured = new Map<UsageRow, UsageCounts>()
  const m = (row: UsageRow): UsageCounts => {
    let v = measured.get(row)
    if (!v) measured.set(row, (v = measure(row)))
    return v
  }
  if (group === 'kind') {
    ids = USAGE_KINDS.filter((k) => kinds.includes(k))
    valueOf = (row, id) => m(row)[id as UsageKind]
  } else {
    const totals = new Map<string, number>()
    for (const day of report.days)
      for (const row of day.rows)
        totals.set(groupId(row, group), (totals.get(groupId(row, group)) || 0) + sumKinds(m(row), kinds))
    const ranked = [...totals.entries()]
      .filter(([, v]) => v > 0)
      .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    const limit = group === 'model' ? MAX_MODEL_SERIES : ranked.length
    ids = ranked.slice(0, limit).map(([id]) => id)
    const rest = ranked.length > limit
    if (rest) ids.push(OTHER_SERIES)
    const known = new Set(ids)
    valueOf = (row, id) => {
      const mine = groupId(row, group)
      return (known.has(mine) ? mine : OTHER_SERIES) === id ? sumKinds(m(row), kinds) : 0
    }
  }
  const series = ids.map((id, i) => ({ key: `s${i}`, id }))
  let total = 0
  const data = report.days.map((day) => {
    const point: Record<string, number | string> = { date: day.date }
    for (const s of series) point[s.key] = 0
    for (const row of day.rows) {
      for (const s of series) {
        const v = valueOf(row, s.id)
        point[s.key] = (point[s.key] as number) + v
        total += v
      }
    }
    return point
  })
  return { series, data, total }
}

export function totalsByKind(report: UsageReport): UsageCounts {
  const out = emptyCounts()
  for (const day of report.days) for (const row of day.rows) addCounts(out, row)
  return out
}

export const emptyReport = (): UsageReport => ({ days: [], sources: [], timeZone: zoneName() })

export interface UsageProject {
  name: string
  path: string
}

const trimEnd = (p: string): string => {
  if (p.length <= 1) return p
  let end = p.length
  while (end > 0 && (p[end - 1] === '/' || p[end - 1] === '\\')) end -= 1
  return p.slice(0, end)
}
const lastPart = (p: string): string => trimEnd(p).split(/[\\/]/).findLast(Boolean) || p

export function projectOf(cwd: string, projects: readonly UsageProject[]): { path: string; name: string } {
  if (!cwd) return { path: '', name: '' }
  const dir = trimEnd(cwd)
  let best: UsageProject | undefined
  for (const p of projects) {
    const root = trimEnd(p.path)
    if (!root) continue
    if (
      (dir === root || dir.startsWith(root + '/') || dir.startsWith(root + '\\')) &&
      (!best || root.length > best.path.length)
    )
      best = { name: p.name, path: root }
  }
  return best || { path: dir, name: lastPart(dir) }
}

export interface BoardDims {
  day: boolean
  agent: boolean
  model?: boolean
  project: boolean
}

export interface BoardLine extends UsageCounts, UsageExtra {
  date: string
  agent: string
  model: string
  project: string
  projectName: string
  unmeasured: UsageKind[]
  models: string[]
  cost?: UsageCost
}

export function unmeasuredKinds(agents: Iterable<string>): UsageKind[] {
  const list = [...agents]
  if (!list.length) return []
  return USAGE_KINDS.filter((kind) => list.every((agent) => UNMEASURED[agent as UsageAgent]?.includes(kind)))
}

export const DEFAULT_DIMS: BoardDims = { day: false, agent: true, model: false, project: true }

export function groupBoard(
  rows: readonly UsageBoardRow[],
  dims: BoardDims,
  price?: (row: UsageBoardRow) => UsageCost
): BoardLine[] {
  const lines = new Map<string, BoardLine>()
  const seen = new Map<string, Set<string>>()
  for (const row of rows) {
    const date = dims.day ? row.date : ''
    const agent = dims.agent ? row.agent : ''
    const model = dims.model ? row.model : ''
    const project = dims.project ? row.project : ''
    const key = [date, agent, model, project].join('\u0000')
    let line = lines.get(key)
    if (!line)
      lines.set(
        key,
        (line = {
          date,
          agent,
          model,
          project,
          projectName: dims.project ? row.projectName : '',
          unmeasured: [],
          models: [],
          ...emptyCounts()
        })
      )
    addUsage(line, row)
    if (!line.models.includes(row.model)) line.models.push(row.model)
    if (price) {
      const c = price(row)
      line.cost = line.cost ? sumCost(line.cost, c) : sumCost(undefined, c)
    }
    const agents = seen.get(key) ?? new Set<string>()
    seen.set(key, agents)
    agents.add(row.agent)
  }
  for (const [key, line] of lines) line.unmeasured = unmeasuredKinds(seen.get(key) ?? new Set())
  return [...lines.values()].toSorted(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      a.agent.localeCompare(b.agent) ||
      a.model.localeCompare(b.model) ||
      sumKinds(b, USAGE_KINDS) - sumKinds(a, USAGE_KINDS) ||
      a.project.localeCompare(b.project)
  )
}

export function boardTotals(rows: readonly UsageBoardRow[]): UsageCounts {
  const out = emptyCounts()
  for (const row of rows) addCounts(out, row)
  return out
}

function sumCost(into: UsageCost | undefined, from: UsageCost): UsageCost {
  if (!into) return { ...from, missing: [...from.missing] }
  for (const k of [
    'input',
    'output',
    'cacheWrite',
    'cacheRead',
    'requests',
    'total',
    'saved',
    'unpriced',
    'premium'
  ] as const)
    into[k] += from[k]
  for (const m of from.missing) if (!into.missing.includes(m)) into.missing.push(m)
  return into
}

export function costTotals(lines: readonly BoardLine[]): UsageCost | undefined {
  let out: UsageCost | undefined
  for (const line of lines) if (line.cost) out = sumCost(out, line.cost)
  return out
}

export function buildCoverage(
  ids: readonly AgentId[],
  data: { records: Record<string, number>; sources: readonly UsageSource[]; withheld?: readonly AgentId[] }
): UsageCoverage[] {
  const withheld = new Set(data.withheld ?? [])
  return ids.map((agent) => {
    if (withheld.has(agent)) return { agent, status: 'withheld', files: 0, records: 0, folders: [] }
    const source = data.sources.find((s) => s.agent === agent)
    if (!source || !USAGE_AGENTS.includes(agent as UsageAgent))
      return { agent, status: 'no-data', files: 0, records: 0, folders: [] }
    const records = data.records[agent] || 0
    return { agent, status: records > 0 ? 'measured' : 'none', files: source.files, records, folders: source.folders }
  })
}

const FORMULA = /^[=+\-@\t\r]/

export const csvCell = (value: string | number): string => {
  let text = String(value)
  if (typeof value === 'string' && FORMULA.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export const totalColumn = (kinds: readonly UsageKind[]): string =>
  `total_${USAGE_KINDS.filter((k) => kinds.includes(k))
    .map((k) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`))
    .join('_plus_')}`

export interface CsvMoney {
  currency: string
  rate: number
  decimals?: number
}

const COST_PARTS = ['input', 'output', 'cacheWrite', 'cacheRead', 'requests', 'total'] as const

export function boardCsv(
  lines: readonly BoardLine[],
  dims: BoardDims,
  kinds: readonly UsageKind[],
  money?: CsvMoney
): string {
  const head: string[] = []
  if (dims.day) head.push('date')
  if (dims.agent) head.push('agent')
  if (dims.model) head.push('model')
  if (dims.project) head.push('project')
  head.push('input', 'output', 'cache_write', 'cache_read', totalColumn(kinds))
  const code = money?.currency.toLowerCase()
  if (money)
    head.push(
      ...COST_PARTS.map(
        (k) =>
          `cost_${k === 'requests' ? 'premium_requests' : k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}_${code}`
      )
    )
  const out = [head.join(',')]
  for (const line of lines) {
    const cells: Array<string | number> = []
    if (dims.day) cells.push(line.date)
    if (dims.agent) cells.push(line.agent)
    if (dims.model) cells.push(line.model)
    if (dims.project) cells.push(line.project || line.projectName)
    for (const kind of USAGE_KINDS) cells.push(line.unmeasured.includes(kind) ? '' : line[kind])
    cells.push(sumKinds(line, kinds))
    if (money) {
      const c = line.cost
      const digits = money.decimals ?? 4
      const fixed = (usd: number): string => (usd * money.rate).toFixed(digits)
      for (const k of COST_PARTS) {
        if (!c || (c.unpriced && !c.total && !c.premium)) cells.push('')
        else if (k !== 'requests' && k !== 'total' && line.agent === 'copilot') cells.push('')
        else cells.push(fixed(c[k]))
      }
    }
    out.push(cells.map(csvCell).join(','))
  }
  return '\uFEFF' + out.join('\r\n') + '\r\n'
}
