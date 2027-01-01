/*
 * End-to-end check of the layout of the New session dialog, with a stand-in for Claude Code, an agent that is not
 * installed and a custom agent with a long command. The dialog keeps its size and place whichever agent and mode is
 * chosen, the labels and the controls of a row stand on one line, and a command that does not fit is cut inside its
 * card, also when the card is chosen. The hint with the whole text opens under the pointer and for the keyboard, and
 * Escape or a press closes it. axe runs over the dialog.
 * Run: npm run build, then npm run test:e2e -- new-session-dialog
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eachSequential } from '../../src/main/sequential'
import { goTo, launchApp, settle, type Launched } from './helpers'

const COMMAND = 'C:/Users/someone/AppData/Local/cursor-agent/cursor-agent.cmd'
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
let launched: Launched
let temp = ''

const dialog = (page: Page) => page.getByRole('dialog', { name: 'New session' })
const card = (page: Page, name: string) => dialog(page).getByRole('button', { name })
const mode = (page: Page, name: string) => dialog(page).getByRole('radio', { name })
const hint = (page: Page) => page.locator('.cut-hint')

const topOf = async (found: Locator) => Math.round((await found.first().boundingBox())?.y ?? -1)

test.beforeAll(async () => {
  temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-new-session-')))
  const bin = path.join(temp, 'bin')
  const project = path.join(temp, 'demo')
  fs.mkdirSync(bin)
  fs.mkdirSync(project)
  if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'claude.cmd'), '@echo 2.1.0\r\n')
  else fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho 2.1.0\n', { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'no-shell'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  launched = await launchApp(
    (dir) => {
      const file = path.join(dir, 'settings.json')
      const settings = JSON.parse(fs.readFileSync(file, 'utf8')) as object
      const customAgents = [{ id: 'c1', name: 'My agent', command: COMMAND, color: '#64748b' }]
      fs.writeFileSync(file, JSON.stringify({ ...settings, customAgents }))
      fs.writeFileSync(
        path.join(dir, 'projects.json'),
        JSON.stringify([
          { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
        ])
      )
    },
    {
      PATH: [bin, process.env.PATH ?? ''].join(path.delimiter),
      SHELL: path.join(bin, 'no-shell'),
      HOME: temp,
      USERPROFILE: temp
    }
  )
  const { page } = launched
  await goTo(page, 'agents')
  await settle(page, 300)
  await page.getByRole('main').getByRole('button', { name: 'New session' }).first().click()
  await expect(card(page, 'Claude Code')).toContainText('2.1.0')
  await expect(card(page, 'Amp')).toBeHidden()
  await dialog(page)
    .getByRole('button', { name: /^Show agents that are not installed/ })
    .click()
})

test.afterAll(async () => {
  await launched?.close()
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
})

test('the dialog keeps its size and place in every mode and with every kind of agent', async () => {
  const { page } = launched
  await card(page, 'Claude Code').click()
  const place = async () => Object.values((await dialog(page).boundingBox()) ?? {}).map(Math.round)
  const first = await place()
  const same = async () => expect(await place()).toEqual(first)
  await eachSequential(['Claude Code', 'Amp', 'My agent'], async (agent) => {
    await card(page, agent).click()
    await same()
    await eachSequential(['Chat', 'ACP', 'Terminal'], async (name) => {
      await mode(page, name).click()
      await expect(mode(page, name)).toBeChecked()
      await same()
    })
  })
  await card(page, 'plain shell').click()
  await same()
})

test('the labels and the controls of a row stand on one line', async () => {
  const { page } = launched
  await card(page, 'Claude Code').click()
  await mode(page, 'Chat').click()
  const row = dialog(page).locator('.start-fields').nth(1)
  const tops = {
    labels: await Promise.all((await row.locator('.field > span').all()).map(topOf)),
    controls: await Promise.all(
      [row.locator('input'), row.locator('.start-mode > div'), row.locator('.choice button')].map(topOf)
    )
  }
  expect(new Set(tops.labels).size).toBe(1)
  expect(tops.labels).toHaveLength(3)
  expect(new Set(tops.controls).size).toBe(1)
})

test('a long command stays in its card and its hint shows it whole', async () => {
  const { page } = launched
  const mine = card(page, 'My agent')
  await mine.click()
  const command = mine.getByText(COMMAND)
  const [outer, inner] = [await mine.boundingBox(), await command.boundingBox()]
  expect((inner?.x ?? 0) + (inner?.width ?? 0)).toBeLessThanOrEqual((outer?.x ?? 0) + (outer?.width ?? 0))

  await dialog(page).getByRole('heading').hover()
  await mine.hover()
  await expect(hint(page)).toHaveText(COMMAND)
  await expect(hint(page)).toBeInViewport({ ratio: 1 })
  await hint(page).hover()
  await page.waitForTimeout(400)
  await expect(hint(page)).toBeVisible()
  await hint(page).click()
  await expect(hint(page)).toHaveCount(0)
  await expect(dialog(page)).toBeVisible()

  await card(page, 'plain shell').focus()
  await page.keyboard.press('Tab')
  await expect(mine).toBeFocused()
  await expect(hint(page)).toHaveText(COMMAND)
  await card(page, 'Claude Code').hover()
  await expect(hint(page)).toHaveCount(0)
})

test('the dialog passes axe', async () => {
  const { page } = launched
  const { violations } = await new AxeBuilder({ page })
    .setLegacyMode()
    .include('[role="dialog"]')
    .withTags(TAGS)
    .analyze()
  expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html}`))).toEqual([])
})
