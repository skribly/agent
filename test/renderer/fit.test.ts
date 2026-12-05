/*
 * Tests fitBox of the renderer's lib/fit.ts: a floating box opened near an edge of the window is moved back inside
 * with a margin, and a box larger than the window starts at the margin so its own scroll shows the rest.
 */

import { describe, expect, it } from 'vitest'
import { fitBox } from '../../src/renderer/src/lib/fit'

const viewport = { width: 900, height: 600 }
const menu = { width: 240, height: 300 }

describe('fitBox', () => {
  it('keeps a box that fits where it was asked for', () => {
    expect(fitBox(100, 120, menu, viewport)).toEqual({ left: 100, top: 120 })
  })

  it('moves a box opened at the bottom right corner back inside', () => {
    expect(fitBox(880, 590, menu, viewport)).toEqual({ left: 652, top: 292 })
  })

  it('keeps the margin from the top and left edges', () => {
    expect(fitBox(-20, -5, menu, viewport, 12)).toEqual({ left: 12, top: 12 })
  })

  it('starts a box taller than the window at the margin', () => {
    expect(fitBox(100, 400, { width: 240, height: 800 }, viewport)).toEqual({ left: 100, top: 8 })
  })
})
