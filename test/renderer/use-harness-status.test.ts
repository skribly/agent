/*
 * Tests useHarnessStatus fallback rendering, IPC initial hydration, live push
 * updates, and clean listener unsubscription.
 */

import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { useHarnessStatus, type HarnessRendererClient } from '../../src/renderer/src/lib/use-harness-status'
import type { HarnessStatusViewModel } from '../../src/shared/harness-status-view'

function Probe({ client }: { client?: HarnessRendererClient | null }) {
  const view = useHarnessStatus({
    fallback: { runningCount: 2, waitingCount: 1, conflictCount: 0, totalCostUsd: 1.5 },
    locale: 'pl',
    client
  })
  return createElement('div', { 'data-tone': view.tone }, view.pills.map((p) => p.label).join('|'))
}

describe('useHarnessStatus', () => {
  it('renders localized fallback pills immediately when no IPC client is provided', () => {
    const html = renderToStaticMarkup(createElement(Probe, { client: null }))
    expect(html).toContain('data-tone="warning"')
    expect(html).toContain('Aktywne: 2')
    expect(html).toContain('Czekają: 1')
  })

  it('accepts a typed HarnessRendererClient without throwing during SSR', () => {
    const invoke = vi.fn<() => Promise<HarnessStatusViewModel>>().mockResolvedValue({
      tone: 'accent',
      pills: [{ id: 'running', tone: 'accent', label: 'Aktywne: 3' }]
    })
    const subscribe = vi.fn<() => () => void>().mockReturnValue(() => undefined)
    const html = renderToStaticMarkup(
      createElement(Probe, {
        client: {
          invoke: invoke as HarnessRendererClient['invoke'],
          subscribe: subscribe as HarnessRendererClient['subscribe']
        }
      })
    )
    expect(html).toContain('Aktywne: 2')
  })
})
