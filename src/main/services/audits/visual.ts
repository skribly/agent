/*
 * The visual regression check of a project's key pages (local task "Visual regression after a deploy"). Before a
 * release, `baseline` captures each page at each width in the hidden offscreen window of web.ts (behind the
 * `web-audit` network gate, so the switch "no network calls by the app" stops it) and keeps the PNGs in the data
 * folder (visual-store.ts). After the release, `compare` captures them again, keeps the new shot next to the
 * baseline and compares the two with src/shared/visual-diff.ts, so the report names only the areas that changed and
 * whether each page stays within the tolerance. A page is captured down to its full height (at most 8000 px), one
 * page and width after another. A page without a baseline or one that fails to load is reported, never thrown. visualShot()
 * hands a stored shot to the Audits view as a data address and visualClear() drops a project's shots.
 */
import { nativeImage } from 'electron'
import path from 'node:path'
import type { VisualCheckInput, VisualPageResult, VisualShotKind } from '@shared/types'
import { compareBitmaps, DEFAULT_RATIO_TOLERANCE, withinTolerance, type Bitmap } from '@shared/visual-diff'
import { dataDir } from '../../store'
import { createVisualStore, type VisualStore } from '../visual-store'
import { withPage } from './web'

export const VISUAL_WIDTHS = [390, 900, 1440] as const
export const MAX_PAGES = 20
export const MAX_WIDTHS = 10
export const MAX_HEIGHT = 8000

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function captureShot(url: string, width: number): Promise<Buffer> {
  return withPage(
    url,
    async (win) => {
      const full = Number(await win.webContents.executeJavaScript('document.documentElement.scrollHeight', true))
      const height = Math.min(Math.max(Number.isFinite(full) ? full : 900, 600), MAX_HEIGHT)
      win.setContentSize(width, height)
      await wait(300)
      return (await win.webContents.capturePage()).toPNG()
    },
    { width, height: 900 }
  )
}

export function bitmapOf(png: Buffer): Bitmap {
  const image = nativeImage.createFromBuffer(png)
  const data = new Uint8Array(image.toBitmap())
  const size = image.getSize()
  const scale = Math.sqrt(data.length / 4 / Math.max(1, size.width * size.height)) || 1
  return { width: Math.round(size.width * scale), height: Math.round(size.height * scale), data }
}

function checkInput(input: VisualCheckInput): { urls: string[]; widths: number[] } {
  if (
    !input ||
    typeof input !== 'object' ||
    !Array.isArray(input.urls) ||
    input.urls.some((url) => typeof url !== 'string')
  )
    throw new Error('Podaj od 1 do 20 adresów stron.')
  if (input.widths !== undefined && !Array.isArray(input.widths))
    throw new Error('Szerokość musi być liczbą całkowitą od 320 do 2560 px.')
  const urls = [...new Set(input.urls.map((url) => url.trim()).filter(Boolean))]
  if (urls.length === 0 || urls.length > MAX_PAGES) throw new Error('Podaj od 1 do 20 adresów stron.')
  if (urls.some((url) => !URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)))
    throw new Error('Adres strony musi zaczynać się od http:// albo https://.')
  const widths = [...new Set(input.widths ?? VISUAL_WIDTHS)]
  if (widths.length > MAX_WIDTHS) throw new Error('Podaj najwyżej 10 szerokości.')
  if (widths.some((width) => !Number.isInteger(width) || width < 320 || width > 2560))
    throw new Error('Szerokość musi być liczbą całkowitą od 320 do 2560 px.')
  return { urls, widths }
}

async function checkPage(
  input: VisualCheckInput,
  url: string,
  width: number,
  store: VisualStore,
  capture: typeof captureShot
): Promise<VisualPageResult> {
  try {
    const before = input.mode === 'compare' ? store.read(input.projectId, url, width, 'baseline') : undefined
    if (input.mode === 'compare' && before === undefined) return { url, width, status: 'no-baseline' }
    const shot = await capture(url, width)
    if (input.mode === 'baseline' || before === undefined) {
      store.save(input.projectId, url, width, 'baseline', shot)
      return { url, width, status: 'baseline' }
    }
    store.save(input.projectId, url, width, 'after', shot)
    const diff = compareBitmaps(bitmapOf(before), bitmapOf(shot))
    const passed = withinTolerance(diff, input.ratioTolerance ?? DEFAULT_RATIO_TOLERANCE)
    return { url, width, status: passed ? 'passed' : 'changed', diff }
  } catch (error) {
    return { url, width, status: 'failed', error: error instanceof Error ? error.message : String(error) }
  }
}

const defaultStore = (): VisualStore => createVisualStore(path.join(dataDir(), 'visual'))

export function visualShot(
  opts: { projectId: string; url: string; width: number; kind: VisualShotKind },
  store: VisualStore = defaultStore()
): string | undefined {
  if (!opts || typeof opts !== 'object' || typeof opts.url !== 'string' || typeof opts.projectId !== 'string')
    return undefined
  if (!URL.canParse(opts.url) || !Number.isInteger(opts.width)) return undefined
  const png = store.read(opts.projectId, opts.url, opts.width, opts.kind)
  return png && `data:image/png;base64,${png.toString('base64')}`
}

export function visualClear(projectId: string, store: VisualStore = defaultStore()): boolean {
  return store.clear(projectId)
}

export async function visualCheck(
  input: VisualCheckInput,
  store: VisualStore = defaultStore(),
  capture: typeof captureShot = captureShot
): Promise<VisualPageResult[]> {
  const { urls, widths } = checkInput(input)
  const pairs = urls.flatMap((url) => widths.map((width) => ({ url, width })))
  return pairs.reduce<Promise<VisualPageResult[]>>(
    async (previous, pair) => [...(await previous), await checkPage(input, pair.url, pair.width, store, capture)],
    Promise.resolve([])
  )
}
