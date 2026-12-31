/*
 * Verifies static HTML rendering of HarnessStatusBar in the renderer, including
 * localized pills, conflict danger tone escalation, and budget percentages.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HarnessStatusBar } from '../../src/renderer/src/components/HarnessStatusBar'

describe('HarnessStatusBar', () => {
  it('renders localized status pills and escalates container tone on conflicts', () => {
    const html = renderToStaticMarkup(
      createElement(HarnessStatusBar, {
        status: {
          runningCount: 3,
          waitingCount: 1,
          conflictCount: 2,
          totalCostUsd: 4.2,
          dailyBudgetUsd: 5
        },
        locale: 'pl'
      })
    )

    expect(html).toContain('data-tone="danger"')
    expect(html).toContain('Aktywne: 3')
    expect(html).toContain('Czekają: 1')
    expect(html).toContain('Konflikty: 2')
    expect(html).toContain('$4.20 (84%)')
  })
})
