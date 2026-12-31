/*
 * Verifies the live HarnessRuntime multi-agent coordinator: concurrency and
 * budget guards, parallel file conflict detection, shell retry-loop detection,
 * and live session snapshot generation.
 */

import { describe, expect, it } from 'vitest'
import { createHarnessRuntime } from '../src/main/services/harness-runtime'

describe('harness-runtime', () => {
  it('enforces concurrency and daily budget limits before starting sessions', () => {
    const runtime = createHarnessRuntime({ maxConcurrent: 1, dailyBudgetUsd: 1.0, now: () => 1000 })
    expect(runtime.canStartSession(0.2)).toEqual({ allowed: true, reasons: [] })

    runtime.registerSession({ id: 's1', agent: 'claude', model: 'sonnet', folder: '/repo' })
    runtime.recordUsage('s1', 1000, 500, 0.9)

    expect(runtime.canStartSession(0.2)).toEqual({
      allowed: false,
      reasons: ['concurrency_limit', 'budget_limit']
    })

    runtime.updateStatus('s1', 'finished')
    expect(runtime.canStartSession(0.05)).toEqual({ allowed: true, reasons: [] })
  })

  it('detects parallel file conflicts in a shared folder and shell retry loops', () => {
    const runtime = createHarnessRuntime({ maxConcurrent: 4, retryThreshold: 3, now: () => 2000 })
    runtime.registerSession({ id: 's1', agent: 'claude', model: 'sonnet', folder: '/repo/a' })
    runtime.registerSession({ id: 's2', agent: 'gemini', model: 'pro', folder: '/repo/a' })

    expect(runtime.recordFileTouch('s1', 'src/index.ts')).toEqual([])
    const conflicts = runtime.recordFileTouch('s2', 'src/index.ts')
    expect(conflicts).toEqual([{ folder: '/repo/a', file: 'src/index.ts', sessionIds: ['s1', 's2'] }])

    expect(runtime.recordShellExit('s1', 'npm test', 1).loopDetected).toBe(false)
    expect(runtime.recordShellExit('s1', 'npm   test', 1).loopDetected).toBe(false)
    expect(runtime.recordShellExit('s1', 'npm test', 1)).toEqual({
      loopDetected: true,
      command: 'npm test',
      consecutiveFailures: 3
    })
    expect(runtime.recordShellExit('s1', 'npm test', 0).consecutiveFailures).toBe(0)

    const snap = runtime.getSnapshot()
    expect(snap.runningCount).toBe(2)
    expect(snap.conflicts).toHaveLength(1)
  })
})
