/*
 * Verifies daily agent work summary aggregation and Polish/English Markdown rendering.
 */
import { describe, expect, it } from 'vitest'
import { buildDailyWorkSummary, formatDailySummaryMarkdown } from '../src/shared/daily-summary'

describe('daily-summary', () => {
  it('groups outcomes for a single day, totals tokens/cost, and formats Markdown', () => {
    const summary = buildDailyWorkSummary(
      [
        {
          id: '1',
          title: 'Ship API',
          project: 'tracker',
          agent: 'claude',
          outcome: 'finished',
          updatedAt: '2026-12-30T11:00:00Z',
          inputTokens: 1000,
          outputTokens: 500,
          cachedTokens: 200,
          costUsd: 0.12
        },
        {
          id: '2',
          title: 'Fix build',
          project: 'agent',
          agent: 'codex',
          outcome: 'failed',
          updatedAt: '2026-12-30T12:00:00Z',
          inputTokens: 800,
          outputTokens: 100,
          costUsd: 0.05
        },
        {
          id: '3',
          title: 'Yesterday work',
          project: 'core',
          agent: 'gemini',
          outcome: 'finished',
          updatedAt: '2026-12-29T18:00:00Z',
          inputTokens: 5000,
          outputTokens: 5000,
          costUsd: 1.0
        }
      ],
      '2026-12-30'
    )

    expect(summary.finished).toHaveLength(1)
    expect(summary.failed).toHaveLength(1)
    expect(summary.totals).toEqual({
      sessions: 2,
      inputTokens: 1800,
      outputTokens: 600,
      cachedTokens: 200,
      totalTokens: 2600,
      costUsd: 0.17
    })

    const mdPl = formatDailySummaryMarkdown(summary, 'pl')
    expect(mdPl).toContain('# Podsumowanie dnia agentów (2026-12-30)')
    expect(mdPl).toContain('[tracker] Ship API (claude)')
  })
})
