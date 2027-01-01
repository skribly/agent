/*
 * End-to-end check of the limit brake: with a recorded Claude limit of 83% two queued Claude jobs wait in the Tasks
 * view and name the limit and the reset. "Start anyway", pressed from the keyboard, releases only its own job, axe finds
 * nothing in the light and dark themes, and the switch in Settings → Cost releases the rest.
 * SKRIBLY_E2E_SHOTS=<folder> saves screenshots there. Run: npm run build, then npm run test:e2e -- limit-brake
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, openViewById, setTheme, type Launched } from './helpers'

const HOUR = 3_600_000
let launched: Launched
let project = ''

const seconds = (ms: number): number => Math.round(ms / 1000)

const seed = (dir: string): void => {
  const now = Date.now()
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      {
        id: 'p1',
        name: 'demo',
        path: project,
        color: '#2563eb',
        addedAt: '2026-12-01T10:00:00Z',
        config: {}
      }
    ])
  )
  fs.mkdirSync(path.join(dir, 'limits'))
  fs.writeFileSync(
    path.join(dir, 'limits', 'claude.json'),
    JSON.stringify({
      at: now,
      rate_limits: {
        five_hour: { used_percentage: 83, resets_at: seconds(now + 2 * HOUR) },
        seven_day: { used_percentage: 20, resets_at: seconds(now + 90 * HOUR) }
      }
    })
  )
}

const invoke = <T>(page: Page, method: string, ...args: unknown[]): Promise<T> =>
  page.evaluate(
    ([m, a]) =>
      (
        window as unknown as {
          skribly: { invoke: (m: string, ...a: unknown[]) => Promise<unknown> }
        }
      ).skribly.invoke(m as string, ...(a as unknown[])),
    [method, args] as const
  ) as Promise<T>

const held = async (page: Page): Promise<string[]> => {
  const { items } = await invoke<{ items: { label: string; status: string; hold?: unknown }[] }>(
    page,
    'startQueueState'
  )
  return items.filter((item) => item.status === 'waiting' && item.hold).map((item) => item.label.split(' ').pop() ?? '')
}

const buttons = (page: Page) => page.getByRole('button', { name: /^Start anyway/ })

const shot = async (page: Page, name: string): Promise<void> => {
  const folder = process.env.SKRIBLY_E2E_SHOTS
  if (folder) await page.screenshot({ path: path.join(folder, `limit-brake-${name}.png`) })
}

const expectAccessible = async (page: Page, theme: 'light' | 'dark'): Promise<void> => {
  await setTheme(page, theme)
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .setLegacyMode()
    .analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([])
  await shot(page, theme)
}

test.beforeAll(async () => {
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-e2e-brake-'))
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched?.close()
  fs.rmSync(project, { recursive: true, force: true, maxRetries: 5 })
})

test('held Claude jobs say why they wait and one can be started anyway', async () => {
  const { page } = launched
  await invoke(
    page,
    'startQueueAdd',
    ['WEB-1', 'WEB-2'].map((key) => ({
      kind: 'resume',
      projectId: 'p1',
      key,
      agent: 'claude',
      mode: 'fresh'
    }))
  )
  await openViewById(page, 'tasks')
  await expect(buttons(page)).toHaveCount(2)
  await expect(page.getByText(/83% \(5 h\)/)).toHaveCount(2)
  await expectAccessible(page, 'light')
  await expectAccessible(page, 'dark')
  await buttons(page).first().focus()
  await page.keyboard.press('Enter')
  await expect(buttons(page)).toHaveCount(1)
  expect(await held(page)).toEqual(['WEB-2'])
  await shot(page, 'one-started')
})

test('the switch in the settings releases the jobs that still wait', async () => {
  const { page } = launched
  expect(await held(page)).toEqual(['WEB-2'])
  const settings = await invoke<{ cost: Record<string, unknown> }>(page, 'settingsGet')
  await invoke(page, 'settingsSet', { cost: { ...settings.cost, brake: false } })
  await expect.poll(() => held(page)).toEqual([])
})
