/*
 * Tests HandoffQueueBar static HTML rendering for empty state, bilingual
 * headings, wildcard target labels, and linked Tracker issue keys.
 */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HandoffQueueBar } from '../../src/renderer/src/components/HandoffQueueBar'

describe('HandoffQueueBar', () => {
  it('renders pending handoffs with localized labels and returns empty markup when queue is empty', () => {
    expect(renderToStaticMarkup(createElement(HandoffQueueBar, { items: [], locale: 'pl' }))).toBe('')

    const html = renderToStaticMarkup(
      createElement(HandoffQueueBar, {
        items: [
          { handoffId: 'h1', targetAgent: 'codex', issueKey: 'SKR-88', summary: 'Run verification' },
          { handoffId: 'h2', targetAgent: '*', summary: 'Format diff' }
        ],
        locale: 'pl'
      })
    )

    expect(html).toContain('Kolejka przekazań (2)')
    expect(html).toContain('codex')
    expect(html).toContain('SKR-88')
    expect(html).toContain('dowolny')
  })
})
