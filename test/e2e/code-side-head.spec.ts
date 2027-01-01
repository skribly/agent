/*
 * End-to-end check of the head of the side panel in the Code view, on a seeded repository with 278 changed files: its
 * five tabs stay on one line and inside the panel at the narrowest, a small, the usual and a wide width.
 * Run: npm run build, then npm run test:e2e -- code-side-head
 */

import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eachSequential } from '../../src/main/sequential'
import { goTo, launchApp, settle, type Launched } from './helpers'

let launched: Launched
let project = ''

test.beforeAll(async () => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-side-head-'))
  execFileSync('git', ['init', '-q'], { cwd: project })
  for (let i = 0; i < 278; i++) fs.writeFileSync(path.join(project, `file-${i}.txt`), 'text\n')
  launched = await launchApp((dir) =>
    fs.writeFileSync(
      path.join(dir, 'projects.json'),
      JSON.stringify([
        { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
      ])
    )
  )
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('the tabs of the side panel stay on one line at every width', async () => {
  const { page } = launched
  await goTo(page, 'code')
  const tabs = page.getByRole('radiogroup', { name: 'Side panel' })
  await expect(tabs).toContainText('278')
  await eachSequential([240, 268, 340, 500], async (width) => {
    await page.evaluate((w) => localStorage.setItem('skribly.code.side', String(w)), width)
    await page.reload()
    await page.waitForSelector('[data-rail="bar"]', { state: 'attached' })
    await settle(page, 300)
    await goTo(page, 'code')
    await expect(tabs).toContainText('278')
    await expect(tabs.getByRole('radio', { name: 'History', exact: true })).toBeVisible()
    const head = await page.locator('.code-side-head').boundingBox()
    const boxes = await Promise.all((await tabs.getByRole('radio').all()).map((tab) => tab.boundingBox()))
    expect(boxes).toHaveLength(5)
    expect(new Set(boxes.map((box) => Math.round(box?.y ?? -1))).size).toBe(1)
    const last = boxes[4]
    expect((last?.x ?? 0) + (last?.width ?? 0)).toBeLessThanOrEqual((head?.x ?? 0) + (head?.width ?? 0))
  })
})
