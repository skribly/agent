/*
 * Converts live multi-agent harness snapshots into compact status-bar view
 * models for the renderer (active/waiting counts, conflict banner, budget pill)
 * in Polish or English.
 */

export interface HarnessStatusInput {
  runningCount: number
  waitingCount: number
  conflictCount: number
  totalCostUsd: number
  dailyBudgetUsd?: number
}

export interface HarnessStatusPill {
  id: 'running' | 'waiting' | 'conflicts' | 'budget'
  tone: 'neutral' | 'accent' | 'warning' | 'danger'
  label: string
}

export interface HarnessStatusViewModel {
  tone: 'neutral' | 'accent' | 'warning' | 'danger'
  pills: HarnessStatusPill[]
}

export function buildHarnessStatusView(input: HarnessStatusInput, locale: 'pl' | 'en' = 'en'): HarnessStatusViewModel {
  const isPl = locale === 'pl'
  const pills: HarnessStatusPill[] = []

  pills.push({
    id: 'running',
    tone: input.runningCount > 0 ? 'accent' : 'neutral',
    label: isPl ? `Aktywne: ${input.runningCount}` : `Running: ${input.runningCount}`
  })

  if (input.waitingCount > 0) {
    pills.push({
      id: 'waiting',
      tone: 'warning',
      label: isPl ? `Czekaja: ${input.waitingCount}` : `Waiting: ${input.waitingCount}`
    })
  }

  if (input.conflictCount > 0) {
    pills.push({
      id: 'conflicts',
      tone: 'danger',
      label: isPl ? `Konflikty: ${input.conflictCount}` : `Conflicts: ${input.conflictCount}`
    })
  }

  const budget = input.dailyBudgetUsd
  const pct = budget && budget > 0 ? Math.round((input.totalCostUsd / budget) * 100) : undefined
  const budgetTone: HarnessStatusPill['tone'] =
    pct !== undefined && pct >= 100 ? 'danger' : pct !== undefined && pct >= 80 ? 'warning' : 'neutral'

  pills.push({
    id: 'budget',
    tone: budgetTone,
    label: pct !== undefined ? `$${input.totalCostUsd.toFixed(2)} (${pct}%)` : `$${input.totalCostUsd.toFixed(2)}`
  })

  const tone: HarnessStatusViewModel['tone'] = pills.some((p) => p.tone === 'danger')
    ? 'danger'
    : pills.some((p) => p.tone === 'warning')
      ? 'warning'
      : pills.some((p) => p.tone === 'accent')
        ? 'accent'
        : 'neutral'

  return { tone, pills }
}
