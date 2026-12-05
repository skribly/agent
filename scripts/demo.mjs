/*
 * The shared server and helpers of the demo mode for screenshots (screenshots.mjs) and recordings (recordings.mjs):
 * the interface runs in a plain browser on sample data (src/renderer/src/lib/mock.ts), so neither Electron nor real
 * projects are needed.
 *
 * The interface language of the material defaults to English; SKRIBLY_DEMO_LANG=pl switches it to Polish.
 * The server runs without HMR and file watching, so an edit in src/ during a capture cannot reload the page mid recording.
 * The demo settings (language, whether the guide starts on its own) are written to localStorage before the page starts, and
 * the demo runs on its defaults when localStorage is unavailable. Views are switched through the sidebar rail by the link
 * of the view (href /<view>, the ids of src/renderer/src/nav.ts), opening each section until the link shows, because the
 * labels change with the interface language. A click on an element that is missing is skipped, so it never aborts a
 * recording.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createServer } from 'vite'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const demoLanguage = process.env.SKRIBLY_DEMO_LANG || 'en'

export async function startDemo(port = 5199) {
  const server = await createServer({
    configFile: false,
    root: path.join(root, 'src/renderer'),
    resolve: { alias: { '@shared': path.join(root, 'src/shared'), '@': path.join(root, 'src/renderer/src') } },
    plugins: [react(), tailwindcss()],
    worker: { format: 'es' },
    server: { port, strictPort: true, hmr: false, watch: { ignored: ['**/*'] } },
    logLevel: 'warn'
  })
  await server.listen()
  return { server, url: `http://localhost:${port}/` }
}

export async function seedSettings(context, settings) {
  await context.addInitScript(
    ([key, value]) => {
      try {
        if (sessionStorage.getItem('skribly.demo.seeded')) return
        sessionStorage.setItem('skribly.demo.seeded', '1')
        const prev = JSON.parse(localStorage.getItem(key) || '{}')
        localStorage.setItem(key, JSON.stringify({ ...prev, ...value }))
      } catch {}
    },
    ['skribly.demo.settings', { language: demoLanguage, ...settings }]
  )
}

const navSource = fs.readFileSync(path.join(root, 'src/renderer/src/nav.ts'), 'utf8')
const viewOrder = [...navSource.matchAll(/\{\s*id:\s*'([\w-]+)'/g)].map((m) => m[1])

export async function openView(page, id, wait = 900) {
  if (!viewOrder.includes(id)) throw new Error(`Nieznany widok: ${id} (znane: ${viewOrder.join(', ')})`)
  const link = page.locator(`[data-rail] a[href="/${id}"]`).first()
  const sections = page.locator('[data-rail="nav"] li > :is(button, a, [role="button"])')
  const reveal = async (i, n) => {
    if (i >= n || (await link.isVisible())) return
    await sections.nth(i).click()
    await page.waitForTimeout(250)
    await reveal(i + 1, n)
  }
  await reveal(0, await sections.count())
  await link.click()
  await page.waitForTimeout(wait)
}

export async function tryClick(page, selector, wait = 700) {
  const el = page.locator(selector).first()
  if (await el.count()) {
    await el.click().catch(() => undefined)
    await page.waitForTimeout(wait)
    return true
  }
  return false
}
