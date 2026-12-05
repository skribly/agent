/*
 * Tests of the screenshot comparison (src/shared/visual-diff.ts): equal bitmaps pass, noise within the channel
 * tolerance does not count, a changed block becomes one area with its exact bounds, two separate changes stay two
 * areas, biggest first, touching tiles merge, alpha is ignored, a size change counts the extra part and fails, and a
 * bitmap whose data does not match its size is refused.
 */
import { describe, expect, it } from 'vitest'
import { compareBitmaps, withinTolerance, type Bitmap } from '../src/shared/visual-diff'

function bitmap(width: number, height: number, paint?: (x: number, y: number) => number[] | undefined): Bitmap {
  const data = new Uint8Array(width * height * 4).fill(255)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const colour = paint?.(x, y)
      if (colour) data.set(colour, (y * width + x) * 4)
    }
  return { width, height, data }
}

const inside = (x: number, y: number, x0: number, y0: number, w: number, h: number) =>
  x >= x0 && x < x0 + w && y >= y0 && y < y0 + h

describe('visual diff', () => {
  it('passes equal bitmaps and noise within the tolerance', () => {
    const base = bitmap(100, 80)
    expect(compareBitmaps(base, bitmap(100, 80))).toMatchObject({ changedPixels: 0, ratio: 0, areas: [] })
    const noisy = bitmap(100, 80, (x, y) => ((x + y) % 3 === 0 ? [240, 250, 235, 0] : undefined))
    const diff = compareBitmaps(base, noisy)
    expect(diff.changedPixels).toBe(0)
    expect(withinTolerance(diff)).toBe(true)
  })

  it('reports a changed block as one area with its bounds', () => {
    const after = bitmap(100, 80, (x, y) => (inside(x, y, 10, 20, 5, 4) ? [0, 0, 0, 255] : undefined))
    const diff = compareBitmaps(bitmap(100, 80), after, { tile: 1 })
    expect(diff.changedPixels).toBe(20)
    expect(diff.areas).toEqual([{ x: 10, y: 20, width: 5, height: 4, pixels: 20 }])
    expect(withinTolerance(diff)).toBe(false)
    expect(withinTolerance(diff, 0.01)).toBe(true)
  })

  it('keeps separate changes apart, biggest first, and merges touching tiles', () => {
    const after = bitmap(128, 64, (x, y) =>
      inside(x, y, 0, 0, 40, 10) || inside(x, y, 100, 50, 3, 3) ? [255, 0, 0, 255] : undefined
    )
    const diff = compareBitmaps(bitmap(128, 64), after, { tile: 32 })
    expect(diff.areas).toEqual([
      { x: 0, y: 0, width: 64, height: 32, pixels: 400 },
      { x: 96, y: 32, width: 32, height: 32, pixels: 9 }
    ])
  })

  it('ignores the alpha channel', () => {
    const after = bitmap(10, 10, () => [255, 255, 255, 0])
    expect(compareBitmaps(bitmap(10, 10), after).changedPixels).toBe(0)
  })

  it('counts the extra part of a bigger screenshot and fails a size change', () => {
    const diff = compareBitmaps(bitmap(10, 10), bitmap(10, 12), { tile: 10 })
    expect(diff).toMatchObject({ width: 10, height: 12, sizeChanged: true, changedPixels: 20, totalPixels: 120 })
    expect(diff.areas).toEqual([{ x: 0, y: 10, width: 10, height: 2, pixels: 20 }])
    expect(withinTolerance(diff, 1)).toBe(false)
  })

  it('refuses a bitmap whose data does not match its size', () => {
    expect(() => compareBitmaps({ width: 2, height: 2, data: new Uint8Array(3) }, bitmap(2, 2))).toThrow(
      'the first screenshot must hold four bytes for each of its 2×2 pixels'
    )
  })
})
