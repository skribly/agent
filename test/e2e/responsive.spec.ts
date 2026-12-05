/*
 * Responsive checks of the Agent window: every main view is opened at the window widths 1920, 1440, 1280, 1024, 900,
 * 768 and 640 and the heights 900 and 600 (640 by 480 is the smallest window the app allows). At each size the document
 * must not scroll sideways and no visible element may stick out of the viewport unless a scrolling ancestor of its own
 * holds it. The sidebar (the kit's SidebarRail) must follow the shell rule: a compact rail from 900 px up and the kit's drawer below it. With
 * RESPONSIVE_REPORT=<file> the offenders are written to that file as JSON and the spec does not fail, which is how the
 * measuring is done before a fix. Screenshots of every view at 1440, 1024 and 640 in light and dark go to
 * .docs/screenshots/responsive/ when RESPONSIVE_SHOTS=1.
 */

import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, openViewQuick, root, setTheme, settle, VIEWS, type Launched, type ViewName } from './helpers'

const WIDTHS = [1920, 1440, 1280, 1024, 900, 768, 640]
const HEIGHTS = [900, 600]
const SHOT_WIDTHS = [1440, 1024, 640]
const report = process.env.RESPONSIVE_REPORT
const shots = process.env.RESPONSIVE_SHOTS === '1'
const found: Array<{ view: string; width: number; height: number; issue: string }> = []

let launched: Launched

test.beforeAll(async () => {
  launched = await launchApp()
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-resp-'))
  fs.writeFileSync(path.join(repo, 'README.md'), '# Demo\n')
  fs.writeFileSync(path.join(repo, 'package.json'), '{"name":"demo","scripts":{"dev":"vite"}}\n')
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' })
  git('init', '-q')
  git('add', '.')
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'init')
  fs.writeFileSync(path.join(repo, 'README.md'), '# Demo\n\nchanged\n')
  const { page } = launched
  const id = await page.evaluate(async (dir) => {
    const bridge = (
      window as unknown as { skribly: { invoke: (m: string, a?: unknown) => Promise<{ id: string } | null> } }
    ).skribly
    const project = await bridge.invoke('projectAdd', dir)
    await bridge.invoke('termCreate', { kind: 'shell', cwd: dir, projectId: project?.id, title: 'demo' }).catch(() => 0)
    return project?.id
  }, repo)
  if (id) {
    await page.evaluate((v) => {
      localStorage.setItem('skribly.project', v)
      localStorage.setItem('skribly.dock.open', '1')
    }, id)
    await page.reload()
    await page.waitForSelector('[data-rail="bar"]', { state: 'attached' })
    await settle(page, 300)
  }
})

test.afterAll(async () => {
  await launched.close()
  if (report) fs.writeFileSync(report, JSON.stringify(found, null, 1))
})

interface Metrics {
  scrollX: boolean
  outside: string[]
  cut: string[]
  rail: 'rail' | 'drawer'
}

function measure(): Metrics {
  const vw = window.innerWidth
  const clipped = (el: Element): boolean => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (
        /(auto|scroll|hidden|clip)/.test(s.overflowX) &&
        (p.getBoundingClientRect().right <= vw + 1 || p === document.body)
      )
        return true
    }
    return false
  }
  const name = (el: Element): string => {
    const cls = String(el.getAttribute('class') ?? '').split(' ')[0]
    return `${el.tagName.toLowerCase()}.${cls}`
  }
  const outside: string[] = []
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) continue
    const s = getComputedStyle(el)
    if (s.visibility === 'hidden' || s.display === 'none' || s.position === 'fixed') continue
    if ((r.right > vw + 1 || r.left < -1) && !clipped(el)) {
      outside.push(
        `${name(el)} < ${el.parentElement ? name(el.parentElement) : ''} < ${el.parentElement?.parentElement ? name(el.parentElement.parentElement) : ''} < ${el.closest('.list, .pane, .view, nav, aside')?.className ?? ''} ${Math.round(r.left)}..${Math.round(r.right)}`
      )
      if (outside.length > 6) break
    }
  }
  const cut: string[] = []
  for (const el of document.querySelectorAll('body *')) {
    const s = getComputedStyle(el)
    if (el.classList.contains('sr-only') || el.classList.contains('react-flow')) continue
    if (!/(hidden|clip)/.test(s.overflowX) || s.textOverflow === 'ellipsis' || s.display === 'none') continue
    if ((s.position === 'fixed' || s.position === 'absolute') && el.clientWidth <= 1) continue
    if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && (el.textContent ?? '').trim()) {
      cut.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} ${el.clientWidth}<${el.scrollWidth}`)
      if (cut.length > 5) break
    }
  }
  for (const el of document.querySelectorAll('body *')) {
    if (el.children.length > 0 || cut.length > 8) continue
    const text = (el.textContent ?? '').trim()
    const box = el.getBoundingClientRect()
    const s = getComputedStyle(el)
    const line = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.4
    if (text.length >= 14 && box.width > 0 && box.width < 90 && box.height >= line * 4 && s.display !== 'none') {
      cut.push(
        `squeezed text ${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} ${Math.round(box.width)}px wide, ${Math.round(box.height / line)} lines`
      )
    }
  }
  const bar = document.querySelector('[data-rail="bar"]')
  const box = bar?.getBoundingClientRect()
  return {
    scrollX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    outside,
    cut,
    rail: !bar || !box || box.width === 0 || box.right <= 0 ? 'drawer' : 'rail'
  }
}

const views = Object.keys(VIEWS) as ViewName[]

function inOrder<T>(items: readonly T[], step: (item: T) => Promise<void>): Promise<void> {
  return items.reduce<Promise<void>>((done, item) => done.then(() => step(item)), Promise.resolve())
}

const sizes = HEIGHTS.flatMap((height) => WIDTHS.map((width) => ({ width, height })))
sizes.push({ width: 640, height: 480 })

for (const { width, height } of sizes) {
  test(`no sideways overflow at ${width}x${height}`, async () => {
    const { page } = launched
    await page.setViewportSize({ width, height })
    await inOrder(views, async (name) => {
      await openViewQuick(page, name)
      const m = await page.evaluate(measure)
      const where = { view: name, width, height }
      if (m.scrollX) found.push({ ...where, issue: 'document scrolls sideways' })
      for (const c of m.cut) found.push({ ...where, issue: `cut text: ${c}` })
      for (const o of m.outside) found.push({ ...where, issue: `outside the viewport: ${o}` })
      if (!report) {
        expect(m.scrollX, `${name} ${width}x${height} scrolls sideways`).toBe(false)
        expect(m.outside, `${name} ${width}x${height} sticks out`).toEqual([])
        expect(m.cut, `${name} ${width}x${height} cuts text`).toEqual([])
        expect(m.rail, `${name} ${width}x${height} navigation`).toBe(width >= 900 ? 'rail' : 'drawer')
      }
    })
  })
}

test('screenshots at 1440, 1024 and 640 in light and dark', async () => {
  test.skip(!shots, 'RESPONSIVE_SHOTS=1 takes them')
  const { page } = launched
  const out = path.join(root, '.docs', 'screenshots', 'responsive')
  fs.mkdirSync(out, { recursive: true })
  const combos = (['light', 'dark'] as const).flatMap((theme) => SHOT_WIDTHS.map((width) => ({ theme, width })))
  await inOrder(combos, async ({ theme, width }) => {
    await setTheme(page, theme)
    await page.setViewportSize({ width, height: 800 })
    await inOrder(views, async (name) => {
      await openViewQuick(page, name, 300)
      await page.screenshot({ path: path.join(out, `${name}-${width}-${theme}.png`) })
    })
  })
})
