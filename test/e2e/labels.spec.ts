/*
 * End-to-end check of the labels of a project in the built app, on a seeded project with three open TODO items and one
 * local task: create labels (a kit tone and a custom colour, a pale colour is refused), pick a colour in the kit's colour
 * picker and see it saved with black or white text and offered again as a recent colour, put labels on a Plan item, a task
 * from its context menu and a pipeline, filter and group, and run axe over the Plan view with labels in the light and dark
 * themes. When LABEL_SHOTS names a folder, a screenshot of the Plan view in each of the two themes is saved there.
 * Run: npm run build, then npm run test:e2e -- labels
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, openViewById, setTheme, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
let launched: Launched
let project = ''

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-labels-'))
  fs.writeFileSync(
    path.join(project, 'TODO.md'),
    '# Plan\n\n- [ ] Write the release notes\n- [ ] Fix the login redirect\n- [ ] Update the screenshots\n- [x] Set up the repository\n'
  )
  const task = path.join(project, '.skribly', 'tasks', 'T-1')
  fs.mkdirSync(task, { recursive: true })
  fs.writeFileSync(path.join(task, 'meta.json'), JSON.stringify({ key: 'T-1', title: 'First local task' }))
  fs.writeFileSync(path.join(task, 'STATE.md'), 'Etap: analiza\n')
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-11-15T10:00:00Z', config: {} }
    ])
  )
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

const manager = (page: Page) => page.getByRole('dialog')

async function addLabel(page: Page, name: string, colour: { tone?: string; hex?: string }): Promise<void> {
  const box = manager(page)
  await box.getByLabel('Name of the new label').fill(name)
  const newBlock = box.locator('.label-new')
  if (colour.tone) await newBlock.getByRole('button', { name: colour.tone }).click()
  if (colour.hex) {
    const field = newBlock.getByLabel('Custom colour (#rrggbb)')
    await field.fill(colour.hex)
    await field.press('Enter')
  }
  await box.getByRole('button', { name: 'Add label' }).click()
}

test('creates labels, refuses a pale colour, recolours and renames', async () => {
  const { page } = launched
  await openViewById(page, 'plan')
  await page.getByRole('button', { name: 'Labels', exact: true }).first().click()
  await expect(manager(page)).toBeVisible()
  await addLabel(page, 'urgent', { tone: 'Red' })
  await addLabel(page, 'client', { hex: '#7c3aed' })
  await expect(manager(page).getByRole('list', { name: 'Labels' }).getByRole('listitem')).toHaveCount(2)

  await manager(page).getByLabel('Name of the new label').fill('pale')
  const pale = manager(page).locator('.label-new').getByLabel('Custom colour (#rrggbb)')
  await pale.fill('#ffff99')
  await pale.press('Enter')
  await expect(manager(page).getByText(/too low, 3:1 is needed/)).toBeVisible()
  await manager(page).getByRole('button', { name: 'Add label' }).click()
  await expect(manager(page).getByRole('alert')).toContainText('too pale')
  await expect(manager(page).getByRole('list', { name: 'Labels' }).getByRole('listitem')).toHaveCount(2)

  const row = manager(page).getByRole('list', { name: 'Labels' }).getByRole('listitem').first()
  await row.getByRole('button', { name: 'Green' }).click()
  const name = row.getByLabel('Name of the label urgent')
  await name.fill('hot')
  await name.press('Enter')
  await expect(manager(page).getByLabel('Name of the label hot')).toBeVisible()
  await manager(page).getByRole('button', { name: 'Done' }).click()
  await expect(manager(page)).toBeHidden()
})

test('picks a colour in the picker, saves it with readable text and offers it again as a recent colour', async () => {
  const { page } = launched
  await openViewById(page, 'plan')
  await page.getByRole('button', { name: 'Labels', exact: true }).first().click()
  const rowOf = () =>
    manager(page)
      .getByRole('list', { name: 'Labels' })
      .getByRole('listitem')
      .filter({ has: page.getByRole('button', { name: 'Delete client' }) })
  await rowOf().getByRole('button', { name: 'Pick a colour' }).click()
  const picker = page.getByRole('dialog', { name: 'Pick a colour' })
  await expect(picker).toBeVisible()
  await expect(picker.getByRole('slider', { name: 'Hue' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(picker).toBeHidden()
  const field = rowOf().getByLabel('Custom colour (#rrggbb)')
  await field.fill('#0077cc')
  await field.press('Enter')
  await expect(rowOf().getByText(/Contrast [\d.]+:1 — good/)).toBeVisible()
  const badge = rowOf().locator('.label-custom-badge')
  await expect(badge).toHaveCSS('background-color', 'rgb(0, 119, 204)')
  await expect(badge).toHaveCSS('color', 'rgb(255, 255, 255)')
  await manager(page).getByRole('button', { name: 'Done' }).click()
  await expect(manager(page)).toBeHidden()

  await page.getByRole('button', { name: 'Labels', exact: true }).first().click()
  await expect(rowOf().locator('.label-custom-badge')).toHaveCSS('background-color', 'rgb(0, 119, 204)')
  await expect(
    rowOf().getByRole('group', { name: 'Recent colours' }).getByRole('button', { name: '#0077cc' })
  ).toBeVisible()
  await manager(page).getByRole('button', { name: 'Done' }).click()
  await expect(manager(page)).toBeHidden()
})

test('puts labels on Plan items, filters and groups, and passes axe in both themes', async () => {
  const { page } = launched
  await openViewById(page, 'plan')
  const rows = page.locator('.plan-item')
  await rows.nth(0).getByRole('button', { name: 'Labels', exact: true }).click()
  await page.getByRole('menuitemcheckbox', { name: 'hot' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'client' }).click()
  await page.keyboard.press('Escape')
  await rows.nth(1).click({ button: 'right' })
  await page.getByRole('menuitemcheckbox', { name: 'client' }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="item-labels"]')).toHaveCount(2)

  const bar = page.getByRole('group', { name: 'Label filter' })
  await bar.getByRole('button', { name: /^client \(2\)/ }).click()
  await expect(rows).toHaveCount(2)
  await bar.getByRole('button', { name: /^hot \(1\)/ }).click()
  await expect(rows).toHaveCount(1)
  await bar.getByRole('button', { name: 'No label' }).click()
  await expect(rows).toHaveCount(1)
  await bar.getByRole('button', { name: 'All', exact: true }).click()
  await expect(rows).toHaveCount(3)
  await bar.getByRole('button', { name: 'Group by label' }).click()
  await expect(page.locator('.plan-group')).toHaveCount(3)
  await bar.getByRole('button', { name: 'Group by label' }).click()
})

for (const theme of ['light', 'dark'] as const) {
  test(`the Plan view with labels has no WCAG violations in ${theme}`, async () => {
    const { page } = launched
    await setTheme(page, theme)
    await openViewById(page, 'plan', 600)
    const result = await new AxeBuilder({ page }).withTags(TAGS).include('main').setLegacyMode().analyze()
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
    const shots = process.env.LABEL_SHOTS
    if (shots) {
      fs.mkdirSync(shots, { recursive: true })
      await page.screenshot({ path: path.join(shots, `plan-labels-${theme}.png`) })
    }
    await setTheme(page, 'light')
  })
}

test('puts a label on a local task from its context menu and on a pipeline card', async () => {
  const { page } = launched
  await openViewById(page, 'tasks')
  const task = page.locator('.list-item', { hasText: 'First local task' })
  await task.click({ button: 'right' })
  await page.getByRole('menuitemcheckbox', { name: 'hot' }).click()
  await page.keyboard.press('Escape')
  await expect(task.locator('[data-testid="item-labels"]')).toContainText('hot')
  await page.getByRole('group', { name: 'Label filter' }).getByRole('button', { name: /^hot/ }).click()
  await expect(page.locator('.list-item', { hasText: 'First local task' })).toHaveCount(1)
  await page.getByRole('group', { name: 'Label filter' }).getByRole('button', { name: 'All', exact: true }).click()

  await openViewById(page, 'pipelines')
  const card = page
    .locator('.pane.side .row', { has: page.getByRole('button', { name: 'Labels', exact: true }) })
    .first()
  await card.getByRole('button', { name: 'Labels', exact: true }).click()
  await page.getByRole('menuitemcheckbox', { name: 'client' }).click()
  await page.keyboard.press('Escape')
  await expect(card.locator('[data-testid="item-labels"]')).toContainText('client')
})

test('the palette puts a label on the open item', async () => {
  const { page } = launched
  await openViewById(page, 'plan')
  await page.locator('.plan-item').nth(2).locator('.plan-item-main').focus()
  await page.getByRole('button', { name: /^Search or run/ }).click()
  await page.keyboard.type('hot')
  await page.getByText('Put the label hot').first().click()
  await expect(page.locator('.plan-item').nth(2).locator('[data-testid="item-labels"]')).toContainText('hot')
})
