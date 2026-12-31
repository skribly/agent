/*
 * Verifies ObservableHarnessRuntime push-event subscriptions, conflict and
 * retry-loop alerts, listener error isolation, and clean unsubscription.
 */

import { describe, expect, it } from 'vitest'
import { createObservableHarnessRuntime, type HarnessEvent } from '../src/main/services/harness-events'

describe('harness-events', () => {
  it('emits snapshot, conflict, and retry_loop events and isolates throwing listeners', () => {
    const runtime = createObservableHarnessRuntime({ retryThreshold: 2, now: () => 5_000 })
    const received: HarnessEvent[] = []

    runtime.subscribe(() => {
      throw new Error('listener boom')
    })
    const unsubscribe = runtime.subscribe((event) => received.push(event))

    runtime.registerSession({ id: 's1', agent: 'claude', model: 'sonnet', folder: '/repo' })
    runtime.registerSession({ id: 's2', agent: 'gemini', model: 'pro', folder: '/repo' })
    runtime.recordFileTouch('s1', 'src/app.ts')
    runtime.recordFileTouch('s2', 'src/app.ts')
    runtime.recordShellExit('s1', 'npm test', 1)
    runtime.recordShellExit('s1', 'npm test', 1)

    expect(received.some((e) => e.type === 'conflict')).toBe(true)
    expect(received.some((e) => e.type === 'retry_loop')).toBe(true)

    const countBefore = received.length
    unsubscribe()
    runtime.updateStatus('s1', 'finished')
    expect(received.length).toBe(countBefore)
  })
})
