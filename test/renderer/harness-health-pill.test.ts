/*
 * Tests HarnessHealthPill rendering localized PL/EN readiness badges and
 * data-can-start attributes for healthy, degraded, blocked, and null states.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HarnessHealthPill } from '../../src/renderer/src/components/HarnessHealthPill'

const baseBudget = {
  allowed: true,
  level: 'ok' as const,
  spentUsd: 1,
  projectedUsd: 1,
  remainingUsd: 9,
  utilizationPct: 10,
  reason: 'Within daily budget'
}

describe('HarnessHealthPill', () => {
  it('returns empty markup when health is null and renders localized status pills otherwise', () => {
    expect(renderToStaticMarkup(createElement(HarnessHealthPill, { locale: 'pl' }))).toBe('')

    const healthyHtml = renderToStaticMarkup(
      createElement(HarnessHealthPill, {
        locale: 'pl',
        initialHealth: {
          status: 'healthy',
          canStartSession: true,
          runningCount: 1,
          waitingCount: 0,
          failedCount: 0,
          conflictCount: 0,
          budget: baseBudget
        }
      })
    )
    expect(healthyHtml).toContain('data-health-status="healthy"')
    expect(healthyHtml).toContain('data-can-start="true"')
    expect(healthyHtml).toContain('Gotowy')

    const degradedHtml = renderToStaticMarkup(
      createElement(HarnessHealthPill, {
        locale: 'en',
        initialHealth: {
          status: 'degraded',
          canStartSession: true,
          runningCount: 1,
          waitingCount: 1,
          failedCount: 1,
          conflictCount: 0,
          budget: baseBudget
        }
      })
    )
    expect(degradedHtml).toContain('data-health-status="degraded"')
    expect(degradedHtml).toContain('Degraded')

    const blockedHtml = renderToStaticMarkup(
      createElement(HarnessHealthPill, {
        locale: 'pl',
        initialHealth: {
          status: 'blocked',
          canStartSession: false,
          runningCount: 1,
          waitingCount: 0,
          failedCount: 0,
          conflictCount: 1,
          budget: { ...baseBudget, allowed: false, level: 'blocked' }
        }
      })
    )
    expect(blockedHtml).toContain('data-health-status="blocked"')
    expect(blockedHtml).toContain('data-can-start="false"')
    expect(blockedHtml).toContain('Zablokowany')
  })
})
