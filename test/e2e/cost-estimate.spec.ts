/*
 * End-to-end check of what the app says before tokens are spent, in the built app on a seeded project: a chat whose
 * last answer reported its model and context, and one finished pipeline run with the use of its steps. A short message
 * says nothing; a large one says its tokens and the least it costs; one that does not fit beside the conversation is a
 * warning; the limit in Settings → Cost turns it off when it is emptied. The Pipelines view gives the average of the
 * earlier run before Run is pressed. axe finds nothing in the light and dark themes.
 * Run: npm run build, then npm run test:e2e -- cost-estimate
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Pipeline } from '../../src/shared/types'
import { launchApp, openView, setTheme, settle, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const SHORT = 'Fix the failing test'
const LARGE = 'word '.repeat(20_000)
const PIPELINE: Pipeline = {
  id: 'plan-build',
  name: 'Plan and build',
  description: '',
  steps: [
    { id: 'plan', agent: 'claude', role: 'Planner', prompt: 'Plan it', stage: 1, allowEdits: false },
    { id: 'build', agent: 'claude', role: 'Builder', prompt: 'Build it', stage: 2, allowEdits: true }
  ]
}
let launched: Launched
let project = ''

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-cost-'))
  const write = (name: string, value: unknown): void => fs.writeFileSync(path.join(dir, name), JSON.stringify(value))
  write('projects.json', [
    { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-11-15T10:00:00Z', config: {} }
  ])
  write('chats.json', [
    {
      id: 'chat-e2e',
      agent: 'claude',
      cwd: project,
      projectId: 'p1',
      title: 'Claude Code 1',
      allowEdits: true,
      busy: false,
      messages: [],
      stats: { subagents: 0, model: 'claude-opus-5', tokens: 100_000, contextWindow: 200_000 },
      dock: true
    }
  ])
  write('pipelines.json', [PIPELINE])
  write('runs.json', [
    {
      id: 'run-1',
      pipelineId: PIPELINE.id,
      projectId: 'p1',
      goal: 'Stop times',
      status: 'done',
      startedAt: '2026-12-01T10:00:00Z',
      finishedAt: '2026-12-01T10:10:00Z',
      handoffFile: '',
      pipeline: PIPELINE,
      steps: PIPELINE.steps.map((step) => ({
        stepId: step.id,
        status: 'done',
        output: 'ok',
        usage: [
          { agent: 'claude', model: 'claude-opus-5', input: 100_000, output: 0, cacheWrite: 0, cacheRead: 100_000 }
        ]
      }))
    }
  ])
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

const composer = (page: Page) => page.locator('.dock textarea')
const notice = (page: Page) => page.locator('.cost-notice')

async function openDock(page: Page): Promise<void> {
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  await composer(page).waitFor({ state: 'visible' })
}

const violations = async (page: Page, part: string): Promise<string[]> => {
  const result = await new AxeBuilder({ page }).include(part).withTags(TAGS).setLegacyMode().analyze()
  return result.violations.map((v) => `${v.id}: ${v.nodes.length}`)
}

test('a large message says what it will use, a short one says nothing', async () => {
  const { page } = launched
  await openDock(page)
  await composer(page).fill(SHORT)
  await expect(notice(page)).toHaveCount(0)
  await composer(page).fill(LARGE)
  await expect(notice(page)).toContainText('Large prompt: about 25K tokens · with the conversation: 125K')
  await expect(notice(page)).toContainText('at least')
  await expect(notice(page)).not.toHaveClass(/warn/)
})

test('a message that does not fit beside the conversation is a warning', async () => {
  const { page } = launched
  await openDock(page)
  await composer(page).fill(LARGE.repeat(5))
  await expect(notice(page)).toHaveClass(/warn/)
  await expect(notice(page)).toContainText('It does not fit in the context window of this model (200K).')
})

for (const theme of ['light', 'dark'] as const) {
  test(`axe finds no violation with the notice shown in the ${theme} theme`, async () => {
    const { page } = launched
    await setTheme(page, theme)
    await openDock(page)
    await composer(page).fill(LARGE)
    await expect(notice(page)).toBeVisible()
    await settle(page)
    expect(await violations(page, '.dock')).toEqual([])
    await openView(page, 'pipelines')
    await expect(page.locator('.cost-notice-line')).toBeVisible()
    await settle(page)
    expect(await violations(page, '[data-tour="pipeline-run"]')).toEqual([])
  })
}

test('Pipelines says what one run uses before Run is pressed', async () => {
  const { page } = launched
  await openView(page, 'pipelines')
  await expect(page.locator('.cost-notice-line')).toContainText('One run uses about 400K tokens')
  await expect(page.locator('.cost-notice-line')).toContainText('average of the latest runs')
})

test('the emptied limit in Settings turns the notice off', async () => {
  const { page } = launched
  await openView(page, 'settings')
  await page.getByRole('button', { name: /^Cost/ }).first().click()
  const limit = page.getByRole('textbox', { name: 'Large prompt: from how many tokens' })
  await limit.fill('')
  await limit.press('Enter')
  await limit.blur()
  await openDock(page)
  await composer(page).fill(LARGE)
  await expect(notice(page)).toHaveCount(0)
})
