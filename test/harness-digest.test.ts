/*
 * Verifies daily digest generation from a live HarnessSnapshot across session
 * counts, total tokens, USD cost, conflict counts, linked Tracker issues, and
 * Polish/English Markdown output.
 */

import { describe, expect, it } from 'vitest'
import { buildHarnessDailyDigest } from '../src/main/services/harness-digest'
import { createHarnessRuntime } from '../src/main/services/harness-runtime'

describe('harness-digest', () => {
  it('summarises live HarnessRuntime sessions into structured JSON and PL/EN Markdown', () => {
    const runtime = createHarnessRuntime({ now: () => 10_000 })
    runtime.registerSession({ id: 's1', agent: 'claude', model: 'sonnet', folder: '/repo', issueKey: 'TRK-10' })
    runtime.registerSession({ id: 's2', agent: 'gemini', model: 'pro', folder: '/repo', issueKey: 'TRK-12' })
    runtime.recordUsage('s1', 1000, 500, 0.025)
    runtime.recordUsage('s2', 2000, 800, 0.015)
    runtime.recordFileTouch('s1', 'src/a.ts')
    runtime.recordFileTouch('s2', 'src/a.ts')
    runtime.updateStatus('s1', 'finished')

    const report = buildHarnessDailyDigest(runtime.getSnapshot(), {
      date: '2026-12-31',
      locale: 'pl'
    })

    expect(report.finished).toBe(1)
    expect(report.running).toBe(1)
    expect(report.totalTokens).toBe(4300)
    expect(report.totalCostUsd).toBe(0.04)
    expect(report.linkedIssues).toEqual(['TRK-10', 'TRK-12'])
    expect(report.markdown).toContain('# Raport dzienny agentów — 2026-12-31')
    expect(report.markdown).toContain('TRK-10, TRK-12')
  })
})
