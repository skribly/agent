/*
 * End-to-end check of the per-project skills in the built app, on the fixture workspace of test/fixtures/skills-workspace
 * and the fixture skills repository of test/fixtures/agent-skills (its fake CLI answers like the real one and writes the
 * same `.skribly/` files). The Skills view shows the doctor problem, "Install or update" runs `init` and turns the fitting
 * skills on, a skill that does not fit the stack is enabled and another one disabled with one click each, and "Train for
 * this project" opens the `agent-skills init` pane and an agent pane handed the train-skills skill. axe runs over the panel
 * in legacy mode, because Electron does not let axe-core/playwright open the extra page its default mode needs.
 * Run: npm run build, then npm run test:e2e -- skills
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, openViewById, root, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
let launched: Launched
let project = ''

const settingsOf = (): { enabled: string[]; disabled: string[] } =>
  JSON.parse(fs.readFileSync(path.join(project, '.skribly', 'agent-skills.json'), 'utf8'))

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-skills-'))
  fs.cpSync(path.join(root, 'test/fixtures/skills-workspace'), project, { recursive: true })
  const skills = path.join(dir, 'agent-skills')
  fs.cpSync(path.join(root, 'test/fixtures/agent-skills'), skills, { recursive: true })
  execFileSync('git', ['init', '-q'], { cwd: skills })
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      {
        id: 'p1',
        name: 'skills-workspace',
        path: project,
        color: '#2563eb',
        addedAt: '2026-11-19T10:00:00Z',
        config: {}
      }
    ])
  )
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true, maxRetries: 5 })
})

test('installs, enables, disables and trains the skills of the fixture workspace', async () => {
  const { page } = launched
  await openViewById(page, 'skills')
  const panel = page.getByTestId('project-skills')
  await expect(panel.getByRole('heading', { name: 'Skills in this project' })).toBeVisible()
  await expect(panel.getByTestId('skills-doctor')).toContainText('no skill is installed for this project')
  const row = (name: string) => panel.locator(`tr[data-skill="${name}"]`)
  await expect(row('wcag-audit')).toContainText('web')
  await expect(row('commit')).toContainText('640')

  await panel.getByRole('button', { name: 'Install or update' }).click()
  await expect(row('commit').getByRole('button', { name: 'Disable commit' })).toBeVisible()
  await expect(panel.getByTestId('skills-doctor')).toHaveCount(0)
  expect(fs.existsSync(path.join(project, '.agents/skills/review/SKILL.md'))).toBe(true)

  await row('wcag-audit').getByRole('button', { name: 'Enable wcag-audit' }).click()
  await expect(row('wcag-audit').getByRole('button', { name: 'Disable wcag-audit' })).toBeVisible()
  await row('review').getByRole('button', { name: 'Disable review' }).click()
  await expect(row('review').getByRole('button', { name: 'Enable review' })).toBeVisible()
  expect(settingsOf()).toEqual({ enabled: ['wcag-audit'], disabled: ['review'] })
  expect(fs.existsSync(path.join(project, '.agents/skills/review'))).toBe(false)

  const axe = await new AxeBuilder({ page })
    .include('[data-testid="project-skills"]')
    .withTags(TAGS)
    .setLegacyMode()
    .analyze()
  expect(axe.violations.map((v) => v.id)).toEqual([])

  await panel.getByRole('button', { name: /Train for this project/ }).click()
  await expect
    .poll(async () =>
      (
        (await page.evaluate(() =>
          (window as unknown as { skribly: { invoke: (m: string) => Promise<unknown> } }).skribly.invoke('termList')
        )) as Array<{ title: string; cwd: string }>
      )
        .filter((t) => t.cwd === project)
        .map((t) => t.title.split(' · ')[0])
        .toSorted()
    )
    .toEqual(['agent-skills init', 'train-skills'])
  await expect.poll(() => fs.existsSync(path.join(project, '.agents/skills/train-skills/SKILL.md'))).toBe(true)
})
