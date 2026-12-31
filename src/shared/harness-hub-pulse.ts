/*
 * Builds a zero-PII Skribly Hub Today pulse card from Skribly Agent's
 * HarnessStatusInput (running/waiting sessions, active file conflicts, and
 * daily USD budget utilization) without leaking prompts, code, or paths.
 */

import type { HarnessStatusInput } from './harness-status-view'

export interface AgentHubPulseCard {
  appId: 'agent'
  title: string
  href: string
  severity: 'ok' | 'attention' | 'critical'
  headlineCount: number
  caption: string
}

export function buildAgentHubPulseCard(
  status: HarnessStatusInput,
  options?: { locale?: 'pl' | 'en'; href?: string }
): AgentHubPulseCard {
  const isPl = options?.locale === 'pl'
  const running = Math.max(0, Math.round(status.runningCount))
  const waiting = Math.max(0, Math.round(status.waitingCount))
  const conflicts = Math.max(0, Math.round(status.conflictCount))
  const budget = status.dailyBudgetUsd
  const pct = budget && budget > 0 ? Math.round((Math.max(0, status.totalCostUsd) / budget) * 100) : 0
  const budgetExceeded = Boolean(budget && budget > 0 && pct >= 100)
  const budgetWarning = Boolean(budget && budget > 0 && pct >= 80 && pct < 100)

  const severity: AgentHubPulseCard['severity'] =
    conflicts > 0 || budgetExceeded ? 'critical' : waiting > 0 || budgetWarning ? 'attention' : 'ok'

  const headlineCount = conflicts > 0 ? conflicts : budgetExceeded ? pct : waiting > 0 ? waiting : running

  const caption =
    conflicts > 0
      ? isPl
        ? `Konflikty plikow agentow: ${conflicts}`
        : `Agent file conflicts: ${conflicts}`
      : budgetExceeded
        ? isPl
          ? `Budzet dzienny przekroczony (${pct}%)`
          : `Daily budget exceeded (${pct}%)`
        : waiting > 0
          ? isPl
            ? `Sesje czekajace na decyzje: ${waiting}`
            : `Sessions waiting for input: ${waiting}`
          : isPl
            ? `Aktywne sesje: ${running} · Koszt: $${status.totalCostUsd.toFixed(2)}`
            : `Running sessions: ${running} · Spend: $${status.totalCostUsd.toFixed(2)}`

  return {
    appId: 'agent',
    title: 'Skribly Agent',
    href: options?.href ?? '/products#agent',
    severity,
    headlineCount,
    caption
  }
}

export function formatAgentHubDigest(status: HarnessStatusInput, locale: 'pl' | 'en' = 'pl'): string {
  const card = buildAgentHubPulseCard(status, { locale })
  return `[${card.severity.toUpperCase()}] ${card.title}: ${card.caption}`
}
