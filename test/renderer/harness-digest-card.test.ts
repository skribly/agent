/*
 * Tests HarnessDigestCard empty rendering when no report is available and full
 * bilingual static HTML rendering when a HarnessDigestSummary is supplied.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HarnessDigestCard } from '../../src/renderer/src/components/HarnessDigestCard'

describe('HarnessDigestCard', () => {
  it('returns empty markup without a report and renders localized metrics and Markdown with one', () => {
    expect(renderToStaticMarkup(createElement(HarnessDigestCard, { date: '2026-12-31', locale: 'pl' }))).toBe('')

    const html = renderToStaticMarkup(
      createElement(HarnessDigestCard, {
        date: '2026-12-31',
        locale: 'pl',
        initialReport: {
          date: '2026-12-31',
          finished: 4,
          running: 1,
          waiting: 0,
          failed: 0,
          totalTokens: 12000,
          totalCostUsd: 1.75,
          conflictCount: 0,
          linkedIssues: ['SKR-10', 'SKR-11'],
          markdown: '# Raport dzienny agentów — 2026-12-31'
        }
      })
    )

    expect(html).toContain('Raport dzienny agentów (2026-12-31)')
    expect(html).toContain('Ukończone: 4')
    expect(html).toContain('$1.75')
    expect(html).toContain('SKR-10, SKR-11')
    expect(html).toContain('# Raport dzienny agentów — 2026-12-31')
  })
})
