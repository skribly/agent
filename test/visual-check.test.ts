/*
 * Tests of the visual regression run (src/main/services/audits/visual.ts) with Electron's nativeImage mocked to read
 * a tiny raw format and a fake capture: `baseline` stores one shot per page and width, `compare` reports a page
 * without a baseline, a page that stayed the same as passed, a changed one with its areas, a page that fails to load
 * as failed, keeps the after shot, hands a shot to the view as a data address, clears a project, and refuses bad
 * addresses, too many pages and odd widths.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  nativeImage: {
    createFromBuffer: (png: Buffer) => {
      const width = png.readUInt16BE(0)
      const height = png.readUInt16BE(2)
      return { getSize: () => ({ width, height }), toBitmap: () => png.subarray(4) }
    }
  },
  BrowserWindow: Object,
  session: {}
}))
vi.mock('../src/main/store', () => ({ dataDir: () => os.tmpdir() }))

const { visualCheck, visualClear, visualShot } = await import('../src/main/services/audits/visual')
const { createVisualStore } = await import('../src/main/services/visual-store')

function shot(width: number, height: number, dark: (x: number, y: number) => boolean = () => false): Buffer {
  const out = Buffer.alloc(4 + width * height * 4, 255)
  out.writeUInt16BE(width, 0)
  out.writeUInt16BE(height, 2)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) if (dark(x, y)) out.fill(0, 4 + (y * width + x) * 4, 4 + (y * width + x) * 4 + 3)
  return out
}

const capture = async () => shot(1, 1)

let tmp: string
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'visual-check-'))
})
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

const A = 'https://example.test/'
const B = 'https://example.test/pricing'

describe('visual check', () => {
  it('stores baselines, then reports passed, changed, missing and failed pages', async () => {
    const store = createVisualStore(tmp)
    const baseline = await visualCheck(
      { projectId: 'p1', urls: [A], widths: [400], mode: 'baseline' },
      store,
      async () => shot(40, 30)
    )
    expect(baseline).toEqual([{ url: A, width: 400, status: 'baseline' }])
    expect(store.read('p1', A, 400, 'baseline')).toBeDefined()

    const same = await visualCheck({ projectId: 'p1', urls: [A, B], widths: [400], mode: 'compare' }, store, async () =>
      shot(40, 30)
    )
    expect(same.map((r) => r.status)).toEqual(['passed', 'no-baseline'])
    expect(store.read('p1', A, 400, 'after')).toBeDefined()

    const changed = await visualCheck({ projectId: 'p1', urls: [A], widths: [400], mode: 'compare' }, store, async () =>
      shot(40, 30, (x, y) => x < 10 && y < 5)
    )
    expect(changed[0]).toMatchObject({ status: 'changed', diff: { changedPixels: 50 } })
    expect(changed[0].diff?.areas).toEqual([{ x: 0, y: 0, width: 32, height: 30, pixels: 50 }])

    const failed = await visualCheck(
      { projectId: 'p1', urls: [A], widths: [400], mode: 'compare' },
      store,
      async () => {
        throw new Error('Strona nie załadowała się w 30 s.')
      }
    )
    expect(failed).toEqual([{ url: A, width: 400, status: 'failed', error: 'Strona nie załadowała się w 30 s.' }])
  })

  it('hands a stored shot over as a data address and clears a project', async () => {
    const store = createVisualStore(tmp)
    await visualCheck({ projectId: 'p1', urls: [A], widths: [400], mode: 'baseline' }, store, async () => shot(2, 2))
    const shown = visualShot({ projectId: 'p1', url: A, width: 400, kind: 'baseline' }, store)
    expect(shown?.startsWith('data:image/png;base64,')).toBe(true)
    expect(visualShot({ projectId: 'p1', url: A, width: 400, kind: 'after' }, store)).toBeUndefined()
    expect(visualClear('p1', store)).toBe(true)
    expect(visualShot({ projectId: 'p1', url: A, width: 400, kind: 'baseline' }, store)).toBeUndefined()
  })

  it('refuses bad addresses, too many pages and odd widths', async () => {
    const store = createVisualStore(tmp)
    await expect(
      visualCheck({ projectId: 'p1', urls: ['file:///etc/passwd'], mode: 'baseline' }, store, capture)
    ).rejects.toThrow('http:// albo https://')
    await expect(visualCheck({ projectId: 'p1', urls: [], mode: 'baseline' }, store, capture)).rejects.toThrow(
      'od 1 do 20'
    )
    const many = Array.from({ length: 21 }, (_, i) => `https://example.test/${i}`)
    await expect(visualCheck({ projectId: 'p1', urls: many, mode: 'baseline' }, store, capture)).rejects.toThrow(
      'od 1 do 20'
    )
    await expect(
      visualCheck({ projectId: 'p1', urls: [A], widths: [100], mode: 'baseline' }, store, capture)
    ).rejects.toThrow('od 320 do 2560')
  })
})
