/*
 * Axe and screenshot check of eight main views in each of the four themes (light, dark, contrast, system).
 * Each view is opened in the built app, the WCAG 2.0, 2.1 and 2.2 A and AA rules of axe-core must report no violation,
 * and a screenshot is saved to .docs/screenshots/u1/<view>-<theme>.png. The view names map to the nearest real views
 * (see helpers.ts): workspaces is the worktrees view, usage the resources view, extensions the plugins and MCP view,
 * extend the plugin review view (Rozbuduj agenta).
 * Left out of the axe scope are only third-party canvases whose inner markup the app does not own:
 *   .xterm            the terminal of xterm.js
 *   .monaco-editor    the code editor
 *   .react-flow       the pipeline canvas (nodes and edges drawn by the library)
 * Run: npm run build, then npm run test:e2e -- views
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { launchApp, openView, root, setTheme, THEMES, VIEWS, type Launched, type ViewName } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const EXCLUDED = ['.xterm', '.monaco-editor', '.react-flow']
const out = path.join(root, '.docs', 'screenshots', 'u1')

let launched: Launched

test.beforeAll(async () => {
  fs.mkdirSync(out, { recursive: true })
  launched = await launchApp()
})

test.afterAll(async () => {
  await launched.close()
})

for (const theme of THEMES) {
  for (const view of Object.keys(VIEWS) as ViewName[]) {
    test(`${view} in ${theme} has no WCAG violations`, async () => {
      const { page } = launched
      await setTheme(page, theme)
      await openView(page, view)
      let builder = new AxeBuilder({ page }).withTags(TAGS).setLegacyMode()
      for (const selector of EXCLUDED) builder = builder.exclude(selector)
      const result = await builder.analyze()
      await page.screenshot({ path: path.join(out, `${view}-${theme}.png`) })
      const report = result.violations.map(
        (v) => `${v.id}: ${v.help}\n${v.nodes.map((n) => `  ${n.target.join(' ')}\n  ${n.failureSummary}`).join('\n')}`
      )
      expect(report, report.join('\n')).toEqual([])
    })
  }
}
