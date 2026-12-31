/*
 * Tests useHarnessHealth safe null fallback without an IPC client and SSR
 * compatibility when a typed HarnessRendererClient is provided.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { useHarnessHealth } from '../../src/renderer/src/lib/use-harness-health'
import type { HarnessRendererClient } from '../../src/renderer/src/lib/use-harness-status'

function Probe({ client }: { client?: HarnessRendererClient | null }) {
  const health = useHarnessHealth({ estimatedNextCostUsd: 0.5, client })
  return createElement('div', null, health ? health.status : 'unloaded')
}

describe('useHarnessHealth', () => {
  it('returns null safely without an IPC client and during SSR with a typed client', () => {
    expect(renderToStaticMarkup(createElement(Probe, { client: null }))).toBe('<div>unloaded</div>')

    const invoke = vi.fn<() => Promise<unknown>>().mockResolvedValue({ status: 'healthy', canStartSession: true })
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
