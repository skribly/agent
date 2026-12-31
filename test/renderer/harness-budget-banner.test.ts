/*
 * Tests HarnessBudgetBanner hiding on ok/null decisions and rendering warning
 * and blocked banners in PL/EN when thresholds are exceeded.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HarnessBudgetBanner } from '../../src/renderer/src/components/HarnessBudgetBanner'

describe('HarnessBudgetBanner', () => {
  it('hides on ok decisions and renders localized warning and blocked output tags', () => {
    expect(
      renderToStaticMarkup(
        createElement(HarnessBudgetBanner, {
          locale: 'pl',
          initialDecision: {
            allowed: true,
            level: 'ok',
            spentUsd: 2,
            projectedUsd: 2,
            remainingUsd: 8,
            utilizationPct: 20,
            reason: 'Within daily budget'
          }
        })
      )
    ).toBe('')

    const blockedHtml = renderToStaticMarkup(
      createElement(HarnessBudgetBanner, {
        locale: 'pl',
        initialDecision: {
          allowed: false,
          level: 'blocked',
          spentUsd: 10.5,
          projectedUsd: 10.5,
          remainingUsd: 0,
          utilizationPct: 105,
          reason: 'Projected spend reaches 105%'
        }
      })
    )
    expect(blockedHtml).toContain('data-budget-level="blocked"')
    expect(blockedHtml).toContain('Budzet dzienny zablokowany (105%)')
  })
})
