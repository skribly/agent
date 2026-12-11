/*
 * The cost tools of `skribly mcp`: the cost of one local task, session by session, and the cost of today and of this
 * month per agent. Both read what the app already shows (the task's token box and the cost dashboard), priced with the
 * price table in force and the Copilot request price from Settings, in USD. A session of an agent with no usage reader
 * has its tokens and no price. Nothing is written and nothing leaves the machine.
 */
import type { Project, UsageAgent, UsageCost } from '@shared/types'
import { COST_AGENTS, addCost, emptyCost, requestUsd, rowCost } from '@shared/cost'
import { costSummary, currentPrices } from './cost'
import { getSettings } from './settings'
import { taskTokens } from './task-tokens'
import { localTasks } from './tasks'

export interface SessionCostRow {
  agent: string
  id: string
  title: string
  startedAt: string
  endedAt: string
  tokens: number
  usd?: number
  cost?: UsageCost
}

export interface TaskCostView {
  project: string
  key: string
  currency: 'USD'
  sessions: SessionCostRow[]
  tokens: number
  usd: number
  unpriced: number
  missing: string[]
}

const cents = (n: number): number => Math.round(n * 10_000) / 10_000

export async function taskCostView(project: Project, key: unknown): Promise<TaskCostView> {
  const wanted = String(key ?? '').trim()
  if (!wanted) throw new Error('Give the task key.')
  if (!localTasks(project.id).some((t) => t.key === wanted))
    throw new Error(`There is no task "${wanted}" in project ${project.name}.`)
  const settings = getSettings()
  const table = currentPrices(settings)
  const perRequest = requestUsd(settings.cost)
  const tokens = await taskTokens(wanted, project.id)
  const total = emptyCost()
  const sessions = tokens.sessions.map((s): SessionCostRow => {
    const row: SessionCostRow = {
      agent: s.agent,
      id: s.id,
      title: s.title,
      startedAt: new Date(s.startedAt).toISOString(),
      endedAt: new Date(s.endedAt).toISOString(),
      tokens: s.tokens
    }
    if (!COST_AGENTS.includes(s.agent as UsageAgent)) return row
    const cost = s.models.reduce(
      (sum, m) => addCost(sum, rowCost(m.counts, s.agent as UsageAgent, m.model, table, perRequest)),
      emptyCost()
    )
    addCost(total, cost)
    return { ...row, usd: cents(cost.total), cost }
  })
  return {
    project: project.name,
    key: wanted,
    currency: 'USD',
    sessions,
    tokens: tokens.tokens,
    usd: cents(total.total),
    unpriced: total.unpriced,
    missing: [...new Set(total.missing)]
  }
}

export async function costSummaryView() {
  return { currency: 'USD' as const, ...(await costSummary()) }
}
