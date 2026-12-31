/*
 * Tests useHarnessBudgetGuard safe null fallback without an IPC client and SSR
 * compatibility when a typed HarnessRendererClient is supplied.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { useHarnessBudgetGuard } from '../../src/renderer/src/lib/use-harness-budget-guard'
import type { HarnessRendererClient } from '../../src/renderer/src/lib/use-harness-status'

function Probe({ client }: { client?: HarnessRendererClient | null }) {
  const decision = useHarnessBudgetGuard({ estimatedNextCostUsd: 1, client })
  return createElement('div', null, decision ? decision.level : 'unloaded')
}

describe('useHarnessBudgetGuard', () => {
  it('returns null safely without an IPC client and during SSR with a typed client', () => {
    expect(renderToStaticMarkup(createElement(Probe, { client: null }))).toBe('<div>unloaded</div>')

    const invoke = vi.fn<() => Promise<unknown>>().mockResolvedValue({ allowed: true, level: 'ok' })
    const subscribe = vi.fn<() => () => void>().mockReturnValue(() => undefined)
    expect(
      renderToStaticMarkup(
        createElement(Probe, {
          client: {
            invoke: invoke as HarnessRendererClient['invoke'],
            subscribe: subscribe as HarnessRendererClient['subscribe']
          }
        })
      )
    ).toBe('<div>unloaded</div>')
  })
})
