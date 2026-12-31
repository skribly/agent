/*
 * Tests useHarnessDailyDigest safe null fallback without an IPC client and SSR
 * compatibility when a typed HarnessRendererClient is provided.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { useHarnessDailyDigest } from '../../src/renderer/src/lib/use-harness-daily-digest'
import type { HarnessRendererClient } from '../../src/renderer/src/lib/use-harness-status'

function Probe({ client }: { client?: HarnessRendererClient | null }) {
  const report = useHarnessDailyDigest({ date: '2026-12-31', locale: 'pl', client })
  return createElement('div', null, report ? report.markdown : 'empty')
}

describe('useHarnessDailyDigest', () => {
  it('returns null safely during SSR and when no IPC client is provided', () => {
    expect(renderToStaticMarkup(createElement(Probe, { client: null }))).toBe('<div>empty</div>')

    const invoke = vi.fn<() => Promise<unknown>>().mockResolvedValue({ markdown: '# Raport' })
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
    ).toBe('<div>empty</div>')
  })
})
