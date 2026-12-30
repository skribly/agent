/*
 * Verifies formatting picked browser DOM elements and annotated regions into
 * concise composer context blocks.
 */

import { describe, expect, it } from 'vitest'
import { formatPickedBrowserContext } from '../src/shared/browser-element-context'

describe('browser-element-context', () => {
  it('formats URL, element selector, bounding box, snippet, and user note', () => {
    const out = formatPickedBrowserContext({
      url: 'https://tracker.skribly.pl/issues/TRK-1',
      pageTitle: 'TRK-1',
      selector: 'button.submit-btn',
      tagName: 'BUTTON',
      textSnippet: '  Save changes  ',
      bounds: { x: 10.4, y: 20.6, width: 120.2, height: 36.8 },
      annotation: 'Misaligned on 390px viewport'
    })

    expect(out).toContain('Browser context: https://tracker.skribly.pl/issues/TRK-1')
    expect(out).toContain('Element: <button> button.submit-btn')
    expect(out).toContain('Region: 120x37 at (10, 21)')
    expect(out).toContain('Text: "Save changes"')
    expect(out).toContain('Note: Misaligned on 390px viewport')
  })
})
