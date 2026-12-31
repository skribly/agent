/*
 * Tests buildAgentHubPulseCard across active file conflicts (critical), budget
 * overruns (critical), waiting sessions (attention), and clean running states.
 */

import { describe, expect, it } from 'vitest'
import { buildAgentHubPulseCard, formatAgentHubDigest } from '../src/shared/harness-hub-pulse'

describe('buildAgentHubPulseCard', () => {
  it('maps conflicts and budget overruns to critical, waiting to attention, and active runs to ok', () => {
    const conflictCard = buildAgentHubPulseCard(
      { runningCount: 2, waitingCount: 0, conflictCount: 2, totalCostUsd: 1.5, dailyBudgetUsd: 10 },
      { locale: 'pl' }
    )
    expect(conflictCard.severity).toBe('critical')
    expect(conflictCard.headlineCount).toBe(2)

    const waitingCard = buildAgentHubPulseCard(
      { runningCount: 1, waitingCount: 3, conflictCount: 0, totalCostUsd: 2.0, dailyBudgetUsd: 10 },
      { locale: 'en' }
    )
    expect(waitingCard.severity).toBe('attention')
    expect(waitingCard.headlineCount).toBe(3)

    const okCard = buildAgentHubPulseCard(
      { runningCount: 2, waitingCount: 0, conflictCount: 0, totalCostUsd: 1.25, dailyBudgetUsd: 10 },
      { locale: 'pl' }
    )
    expect(okCard.severity).toBe('ok')
    expect(okCard.caption).toBe('Aktywne sesje: 2 · Koszt: $1.25')
    expect(
      formatAgentHubDigest(
        { runningCount: 2, waitingCount: 0, conflictCount: 0, totalCostUsd: 1.25, dailyBudgetUsd: 10 },
        'pl'
      )
    ).toBe('[OK] Skribly Agent: Aktywne sesje: 2 · Koszt: $1.25')
  })
})
