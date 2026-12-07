/*
 * Short recordings for the README from the demo mode (data from src/renderer/src/lib/mock.ts), with the interface
 * in English by default (SKRIBLY_DEMO_LANG=pl for Polish).
 *
 * Frames are collected through the Chrome DevTools Protocol (Page.startScreencast), not from recordVideo: the VP8
 * video of Playwright has compression noise that makes every GIF frame differ from the one before (15 s is about
 * 25 MB). The screencast gives lossless PNG frames only when something changed, with their time, and scripts/gif.py
 * builds a GIF with variable frame lengths from them (at most about 12 frames a second, 1200 px wide, one palette),
 * so a recording is 1 to 5 MB.
 * Usage: npm run recordings [-- agents tour tasks code day-night]   (needs: npx playwright install chromium,
 * python3 with Pillow)
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'
import { openView, root, seedSettings, startDemo } from './demo.mjs'

const out = path.join(root, '.docs', 'media')
fs.mkdirSync(out, { recursive: true })
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-rec-'))

const say = (...parts) => process.stdout.write(`${parts.join(' ')}\n`)
const warn = (...parts) => process.stderr.write(`${parts.join(' ')}\n`)

const VIEWPORT = { width: 1440, height: 900 }
const GIF_WIDTH = 1200
const FPS = 12
const MAX_BYTES = 6 * 1024 * 1024

function fakeCursor() {
  if (document.getElementById('demo-cursor')) return
  if (!document.body) {
    addEventListener('DOMContentLoaded', fakeCursor)
    return
  }
  const style = document.createElement('style')
  style.textContent = `
      #demo-cursor { position: fixed; left: 0; top: 0; width: 22px; height: 22px; z-index: 2147483647; pointer-events: none;
        transform: translate(-100px, -100px); filter: drop-shadow(0 1px 2px rgba(0,0,0,.5)); }
      .demo-ripple { position: fixed; width: 30px; height: 30px; margin: -15px 0 0 -15px; border-radius: 50%; z-index: 2147483646;
        pointer-events: none; border: 2px solid #f5b544; animation: demo-ripple .5s ease-out forwards; }
      @keyframes demo-ripple { from { transform: scale(.3); opacity: 1 } to { transform: scale(1.4); opacity: 0 } }`
  document.head.appendChild(style)
  const cursor = document.createElement('div')
  cursor.id = 'demo-cursor'
  cursor.innerHTML =
    '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 2l16 11.5-7.2 1.3 4.3 7.4-3 1.7-4.3-7.4L4 21z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>'
  document.body.appendChild(cursor)
  addEventListener(
    'mousemove',
    (e) => (cursor.style.transform = `translate(${e.clientX - 3}px, ${e.clientY - 2}px)`),
    true
  )
  addEventListener(
    'mousedown',
    (e) => {
      const r = document.createElement('div')
      r.className = 'demo-ripple'
      r.style.left = `${e.clientX}px`
      r.style.top = `${e.clientY}px`
      document.body.appendChild(r)
      setTimeout(() => r.remove(), 600)
    },
    true
  )
}

async function glide(page, selector, { click = true, wait = 700 } = {}) {
  const el = page.locator(selector).first()
  if (!(await el.count())) {
    warn('  (brak elementu)', selector)
    return false
  }
  const box = await el.boundingBox()
  if (!box) return false
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 })
  await page.waitForTimeout(150)
  if (click) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(wait)
  return true
}

const slowType = (page, text, delay = 45) => page.keyboard.type(text, { delay })

const CLIPS = {
  agents: {
    settings: { tourDone: true },
    async prepare(page) {
      await openView(page, 'agents', 2500)
    },
    async run(page) {
      await page.waitForTimeout(800)
      await glide(page, '.ws-side .list-item:has-text("@impl"), .ws-side [class*="row"]:has-text("@impl")', {
        wait: 1400
      })
      await glide(page, '.pane-slot .term-host', { wait: 500 })
      await slowType(page, 'Add a CSV export to the departures table, same filters')
      await page.keyboard.press('Enter')
      await page.waitForTimeout(3500)
      await page.keyboard.press('Control+b')
      await page.waitForTimeout(500)
      await page.keyboard.press('v')
      await page.waitForTimeout(2200)
      await page.keyboard.press('Control+b')
      await page.waitForTimeout(400)
      await page.keyboard.press('-')
      await page.waitForTimeout(2600)
      await glide(page, '.ws-side :text("2047")', { wait: 2600 })
      await glide(page, '.ws-side :text("Gemini CLI")', { wait: 2600 })
    }
  },

  tour: {
    settings: { tourDone: false },
    async prepare(page) {
      await page.locator('.tour-card').first().waitFor({ timeout: 8000 })
    },
    async run(page) {
      await page.waitForTimeout(6200 * 6)
    }
  },

  tasks: {
    settings: { tourDone: true },
    async prepare(page) {
      await openView(page, 'tasks', 1500)
    },
    async run(page) {
      await page.waitForTimeout(600)
      await glide(page, '[data-tour="tasks-list"] .list-item >> nth=3', { wait: 1800 })
      await glide(page, 'button.bg-accent >> text=/Zacznij z agentem|Start with an agent/', { wait: 1800 })
      await glide(page, '[role="dialog"] button.bg-accent', { wait: 7000 })
    }
  },

  code: {
    settings: { tourDone: true },
    async prepare(page) {
      await openView(page, 'code', 1800)
    },
    async run(page) {
      await page.waitForTimeout(600)
      await page.keyboard.press('ControlOrMeta+p')
      await page.waitForTimeout(700)
      await slowType(page, 'favorites.ts', 120)
      await page.waitForTimeout(800)
      await page.keyboard.press('Enter')
      await page.waitForTimeout(1800)
      const line = page.locator('.monaco-editor .view-line').nth(8)
      if (await line.count()) {
        const box = await line.boundingBox()
        if (box) {
          await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 15 })
          await page.mouse.down()
          await page.mouse.move(box.x + 420, box.y + box.height * 7.5, { steps: 20 })
          await page.mouse.up()
        }
      }
      await page.waitForTimeout(900)
      await page.keyboard.press('ControlOrMeta+Shift+i')
      await page.waitForTimeout(1200)
      await slowType(page, 'Why can this list grow past MAX_STOPS?')
      await page.waitForTimeout(800)
      await page.keyboard.press('ControlOrMeta+Enter')
      await page.waitForTimeout(6000)
    }
  },

  'day-night': {
    settings: { tourDone: true },
    async prepare(page) {
      await openView(page, 'home', 1500)
    },
    async run(page) {
      const toggle = '.statusbar .status-pill:has(svg.lucide-moon), .statusbar .status-pill:has(svg.lucide-sun)'
      await page.waitForTimeout(1200)
      const visit = async (id) => {
        await openView(page, id, 900)
        await glide(page, toggle, { wait: 1500 })
      }
      await ['home', 'code', 'tasks'].reduce((previous, id) => previous.then(() => visit(id)), Promise.resolve())
      await glide(page, toggle, { wait: 1500 })
    }
  }
}

async function record(name) {
  const clip = CLIPS[name]
  if (!clip) throw new Error(`Nieznane nagranie: ${name} (dostępne: ${Object.keys(CLIPS).join(', ')})`)
  const context = await browser.newContext({ viewport: VIEWPORT, colorScheme: 'dark' })
  await seedSettings(context, clip.settings)
  await context.addInitScript(fakeCursor)
  const page = await context.newPage()
  await page.goto(url)
  await page.waitForTimeout(1800)
  await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2)
  await clip.prepare(page)
  await page.mouse.move(VIEWPORT.width * 0.62, VIEWPORT.height * 0.55)
  await page.waitForTimeout(1200)

  const dir = path.join(tmp, name)
  fs.mkdirSync(dir, { recursive: true })
  const frames = []
  const cdp = await context.newCDPSession(page)
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = path.join(dir, `${String(frames.length).padStart(5, '0')}.png`)
    fs.writeFileSync(file, Buffer.from(data, 'base64'))
    frames.push({ file, t: metadata.timestamp ?? Date.now() / 1000 })
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined)
  })
  await cdp.send('Page.startScreencast', {
    format: 'png',
    maxWidth: VIEWPORT.width,
    maxHeight: VIEWPORT.height,
    everyNthFrame: 1
  })
  await clip.run(page)
  const end = Date.now() / 1000
  await cdp.send('Page.stopScreencast')
  await context.close()

  const gif = path.join(out, `${name}.gif`)
  toGif(frames, end, dir, gif)
  const total = frames.length ? end - frames[0].t : 0
  say(
    '✓',
    name,
    `${(fs.statSync(gif).size / 1024 / 1024).toFixed(1)} MB`,
    `${total.toFixed(1)} s`,
    `${frames.length} klatek`
  )
}

const which = process.argv.slice(2).filter((a) => !a.startsWith('-'))
const names = which.length ? which : Object.keys(CLIPS)

const { server, url } = await startDemo(5198)
const browser = await chromium.launch()

try {
  await names.reduce((previous, name) => previous.then(() => record(name)), Promise.resolve())
} finally {
  await browser.close()
  await server.close()
  fs.rmSync(tmp, { recursive: true, force: true })
}

function toGif(frames, end, dir, gif) {
  if (!frames.length) throw new Error(`Brak klatek dla ${gif}`)
  const list = path.join(dir, 'frames.json')
  fs.writeFileSync(list, JSON.stringify({ end, frames }))
  for (const a of [
    { fps: FPS, colors: 192 },
    { fps: 10, colors: 128 },
    { fps: 8, colors: 96 }
  ]) {
    execFileSync(
      'python3',
      [path.join(root, 'scripts', 'gif.py'), list, gif, String(a.fps), String(GIF_WIDTH), String(a.colors)],
      { stdio: 'inherit' }
    )
    if (fs.statSync(gif).size <= MAX_BYTES) return
    say(`  ${path.basename(gif)}: ${(fs.statSync(gif).size / 1024 / 1024).toFixed(1)} MB > 6 MB, ponawiam mniejszym`)
  }
}
