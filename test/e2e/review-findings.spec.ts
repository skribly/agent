/*
 * End-to-end check of the skill findings on the review page of the built app. The seed is a git project with one
 * committed file changed since, and a `.skribly/findings/review.json` of the agent-skills shape that names that file.
 * Opening "Review changes" shows the count on the file header and the finding above its diff, worst first; axe runs
 * over the list at 1440 and 390 px in legacy mode (Electron does not let axe-core/playwright open the page its default mode needs).
 * The review opens only after the change list has loaded, so a busy machine cannot click it while it has nothing to show.
 * The last-turn scope, with no agent run in the folder, says so and shows an empty page.
 * Run: npm run build, then npm run test:e2e -- review-findings
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, openView, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
let launched: Launched
let project = ''

const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.com', ...args], { cwd: project })

const finding = (severity: string, line: number, message: string) => ({
  severity,
  file: 'app.ts',
  line,
  message,
  fix: null
})

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-findings-'))
  git('init', '-q')
  fs.writeFileSync(path.join(project, 'app.ts'), 'export const a = 1\n')
  git('add', 'app.ts')
  git('commit', '-q', '-m', 'first')
  fs.writeFileSync(path.join(project, 'app.ts'), 'export const a = 2\nexport const b = a\n')
  fs.mkdirSync(path.join(project, '.skribly', 'findings'), { recursive: true })
  fs.writeFileSync(
    path.join(project, '.skribly', 'findings', 'review.json'),
    JSON.stringify({
      version: 1,
      skill: 'review',
      createdAt: '2026-11-20T18:00:00.000Z',
      base: null,
      verdict: null,
      findings: [finding('low', 2, 'b only renames a'), finding('high', 1, 'the value changed without a test')]
    })
  )
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'findings', path: project, color: '#2563eb', addedAt: '2026-11-20T10:00:00Z', config: {} }
    ])
  )
}

async function violationsAt({ page }: Launched, width: number): Promise<string[]> {
  await page.setViewportSize({ width, height: 900 })
  await expect(page.locator('.rv-findings')).toBeVisible()
  const axe = await new AxeBuilder({ page }).include('.rv-findings').withTags(TAGS).setLegacyMode().analyze()
  return axe.violations.map((v) => v.id)
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('shows the skill findings of a file above its diff', async () => {
  const { page } = launched
  await openView(page, 'code')
  await expect(page.getByRole('button', { name: 'M app.ts' })).toBeVisible()
  await page.getByRole('button', { name: 'Review changes' }).first().click()
  const file = page.locator('section.rv-file[data-path="app.ts"]')
  await expect(file.getByText('Skill findings: 2')).toBeVisible()
  const list = file.getByRole('list', { name: 'Skill findings for this file' })
  await expect(list.getByRole('listitem')).toHaveText([
    /high.*the value changed without a test/,
    /low.*b only renames a/
  ])
  expect(await violationsAt(launched, 1440)).toEqual([])
  expect(await violationsAt(launched, 390)).toEqual([])
})

test('the last turn scope says when no agent worked in the folder yet', async () => {
  const { page } = launched
  await page.getByRole('radio', { name: 'Last turn' }).click()
  await expect(page.getByText('no agent has started a turn here since the app started')).toBeVisible()
  await expect(page.getByText('The agent changed nothing in its last turn.')).toBeVisible()
  await page.getByRole('radio', { name: 'Uncommitted' }).click()
  await expect(page.locator('section.rv-file[data-path="app.ts"]')).toBeVisible()
})
