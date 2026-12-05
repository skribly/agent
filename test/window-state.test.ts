/*
 * Tests the pure bounds helper of the main window: a saved size is kept above the minimum, a saved position is used only
 * while it falls on a connected display, and a missing or broken state gives the default size.
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_SIZE, MIN_HEIGHT, MIN_WIDTH, usableBounds } from '../src/main/window-state'

const display = { x: 0, y: 0, width: 1920, height: 1080 }

describe('usableBounds', () => {
  it('gives the default size when nothing is saved', () => {
    expect(usableBounds({}, [display])).toEqual(DEFAULT_SIZE)
  })
  it('keeps a saved size and position on a connected display', () => {
    expect(usableBounds({ x: 100, y: 50, width: 1000, height: 700 }, [display])).toEqual({
      x: 100,
      y: 50,
      width: 1000,
      height: 700
    })
  })
  it('raises a size below the minimum', () => {
    expect(usableBounds({ x: 0, y: 0, width: 200, height: 100 }, [display])).toMatchObject({
      width: MIN_WIDTH,
      height: MIN_HEIGHT
    })
  })
  it('drops the position of a window left on a display that is gone', () => {
    expect(usableBounds({ x: 4000, y: 100, width: 1000, height: 700 }, [display])).toEqual({
      width: 1000,
      height: 700
    })
  })
})
