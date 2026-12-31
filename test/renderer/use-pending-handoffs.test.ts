/*
 * Tests usePendingHandoffs safe empty fallback without an IPC client and SSR
 * compatibility when a typed HarnessRendererClient is supplied.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { HandoffQueueBar } from '../../src/renderer/src/components/HandoffQueueBar'
import type { HarnessRendererClient } from '../../src/renderer/src/lib/use-harness-status'
import { usePendingHandoffs } from '../../src/renderer/src/lib/use-pending-handoffs'

function Probe({ client }: { client?: HarnessRendererClient | null }) {
  const items = usePendingHandoffs({ client })
  return createElement(HandoffQueueBar, { items, locale: 'pl' })
}

describe('usePendingHandoffs', () => {
  it('renders empty markup when no IPC client is provided and accepts a typed client safely', () => {
    expect(renderToStaticMarkup(createElement(Probe, { client: null }))).toBe('')

    const invoke = vi.fn<() => Promise<unknown[]>>().mockResolvedValue([])
    const subscribe = vi.fn<() => () => void>().mockReturnValue(() => undefined)
    const html = renderToStaticMarkup(
      createElement(Probe, {
        client: {
          invoke: invoke as HarnessRendererClient['invoke'],
          subscribe: subscribe as HarnessRendererClient['subscribe']
        }
      })
    )
    expect(html).toBe('')
  })
})
