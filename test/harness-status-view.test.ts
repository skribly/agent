/*
 * Verifies renderer status-bar view-model generation from harness metrics,
 * including danger/warning escalation for conflicts and budget thresholds.
 */

import { describe, expect, it } from 'vitest'
import { buildHarnessStatusView } from '../src/shared/harness-status-view'

describe('harness-status-view', () => {
  it('escalates tone to danger on file conflicts or exceeded budget', () => {
    const view = buildHarnessStatusView(
      {
        runningCount: 2,
        waitingCount: 1,
        conflictCount: 1,
        totalCostUsd: 12.5,
        dailyBudgetUsd: 10
      },
      'pl'
    )

    expect(view.tone).toBe('danger')
    expect(view.pills.map((p) => [p.id, p.tone])).toEqual([
      ['running', 'accent'],
      ['waiting', 'warning'],
      ['conflicts', 'danger'],
      ['budget', 'danger']
    ])
    expect(view.pills[0]?.label).toBe('Aktywne: 2')
    expect(view.pills[3]?.label).toBe('$12.50 (125%)')
  })

  it('stays neutral when idle with no conflicts or warnings', () => {
    const view = buildHarnessStatusView(
      {
        runningCount: 0,
        waitingCount: 0,
        conflictCount: 0,
        totalCostUsd: 0.5,
        dailyBudgetUsd: 10
      },
      'en'
    )

    expect(view.tone).toBe('neutral')
    expect(view.pills.map((p) => p.id)).toEqual(['running', 'budget'])
  })
})
