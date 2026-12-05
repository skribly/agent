/*
 * The comparison behind the visual regression check (local task "Visual regression after a deploy"): two screenshots
 * as raw bitmaps of four bytes per pixel (the order of the colour channels does not matter as long as both use the
 * same, as Electron's `toBitmap` does), compared pixel by pixel on the colour channels with a tolerance per channel,
 * so antialiasing and compression noise do not count. Changed pixels are gathered into tiles, and touching tiles are
 * merged into rectangles, so a report shows only the areas that changed. When the sizes differ, the part outside the
 * shared area counts as changed and the result says so. `withinTolerance` decides whether a page passes. Pure, no
 * Node and no DOM; the main process captures and stores the screenshots.
 */

export interface Bitmap {
  width: number
  height: number
  data: Uint8Array
}

export interface ChangedArea {
  x: number
  y: number
  width: number
  height: number
  pixels: number
}

export interface VisualDiff {
  width: number
  height: number
  sizeChanged: boolean
  changedPixels: number
  totalPixels: number
  ratio: number
  areas: ChangedArea[]
}

export interface DiffOptions {
  channelTolerance?: number
  tile?: number
}

export const DEFAULT_CHANNEL_TOLERANCE = 24
export const DEFAULT_TILE = 32
export const DEFAULT_RATIO_TOLERANCE = 0.001

function checkBitmap(bitmap: Bitmap, name: string): void {
  if (!Number.isInteger(bitmap.width) || !Number.isInteger(bitmap.height) || bitmap.width < 0 || bitmap.height < 0)
    throw new TypeError(`${name} has an invalid size`)
  if (bitmap.data.length !== bitmap.width * bitmap.height * 4)
    throw new TypeError(`${name} must hold four bytes for each of its ${bitmap.width}×${bitmap.height} pixels`)
}

function differs(a: Bitmap, b: Bitmap, x: number, y: number, tolerance: number): boolean {
  const i = (y * a.width + x) * 4
  const j = (y * b.width + x) * 4
  return (
    Math.abs(a.data[i] - b.data[j]) > tolerance ||
    Math.abs(a.data[i + 1] - b.data[j + 1]) > tolerance ||
    Math.abs(a.data[i + 2] - b.data[j + 2]) > tolerance
  )
}

function mergeTiles(counts: Map<number, number>, columns: number, tile: number, width: number, height: number) {
  const seen = new Set<number>()
  const areas: ChangedArea[] = []
  for (const start of counts.keys()) {
    if (seen.has(start)) continue
    seen.add(start)
    const stack = [start]
    let minX = Infinity
    let minY = Infinity
    let maxX = -1
    let maxY = -1
    let pixels = 0
    while (stack.length) {
      const key = stack.pop() as number
      const tx = key % columns
      const ty = Math.floor(key / columns)
      pixels += counts.get(key) ?? 0
      minX = Math.min(minX, tx)
      minY = Math.min(minY, ty)
      maxX = Math.max(maxX, tx)
      maxY = Math.max(maxY, ty)
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1]
      ]) {
        const nx = tx + dx
        const ny = ty + dy
        const next = ny * columns + nx
        if (nx >= 0 && nx < columns && ny >= 0 && counts.has(next) && !seen.has(next)) {
          seen.add(next)
          stack.push(next)
        }
      }
    }
    const x = minX * tile
    const y = minY * tile
    areas.push({
      x,
      y,
      width: Math.min((maxX + 1) * tile, width) - x,
      height: Math.min((maxY + 1) * tile, height) - y,
      pixels
    })
  }
  return areas.toSorted((p, q) => q.pixels - p.pixels || p.y - q.y || p.x - q.x)
}

export function compareBitmaps(before: Bitmap, after: Bitmap, options: DiffOptions = {}): VisualDiff {
  checkBitmap(before, 'the first screenshot')
  checkBitmap(after, 'the second screenshot')
  const tolerance = options.channelTolerance ?? DEFAULT_CHANNEL_TOLERANCE
  const tile = Math.max(1, Math.floor(options.tile ?? DEFAULT_TILE))
  const width = Math.max(before.width, after.width)
  const height = Math.max(before.height, after.height)
  const sharedWidth = Math.min(before.width, after.width)
  const sharedHeight = Math.min(before.height, after.height)
  const columns = Math.ceil(width / tile) || 1
  const counts = new Map<number, number>()
  let changedPixels = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const changed = x >= sharedWidth || y >= sharedHeight || differs(before, after, x, y, tolerance)
      if (!changed) continue
      changedPixels += 1
      const key = Math.floor(y / tile) * columns + Math.floor(x / tile)
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  const totalPixels = width * height
  return {
    width,
    height,
    sizeChanged: before.width !== after.width || before.height !== after.height,
    changedPixels,
    totalPixels,
    ratio: totalPixels === 0 ? 0 : changedPixels / totalPixels,
    areas: mergeTiles(counts, columns, tile, width, height)
  }
}

export function withinTolerance(diff: VisualDiff, ratioTolerance: number = DEFAULT_RATIO_TOLERANCE): boolean {
  return !diff.sizeChanged && diff.ratio <= ratioTolerance
}
