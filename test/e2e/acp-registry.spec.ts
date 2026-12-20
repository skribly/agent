/*
 * The ACP Registry page of Settings in the built app, with the recorded registry file as a stand-in for the network
 * (SKRIBLY_E2E_ACP_REGISTRY, honoured only by an unpackaged app): every agent is listed with its read-only install text,
 * an npx agent offers Install, a binary agent offers none, Install opens a confirmation with the exact command and
 * Cancel starts nothing (no install terminal chip or dialog appears), the filter narrows the list, and with the
 * "no network calls" switch on and no stand-in the page says the registry could not be loaded. axe-core reports no
 * WCAG 2.0, 2.1 or 2.2 A and AA violation on the page.
 * Run: npm run build, then npm run test:e2e -- acp-registry
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { launchApp, openView, QUIET_SETTINGS, root, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const fixture = path.join(root, 'test', 'fixtures', 'acp-registry-2026-12-12.json')

const openRegistry = async (launched: Launched) => {
  await openView(launched.page, 'settings')
  await launched.page.locator('button[aria-labelledby^="sec-acp-label"]').click()
  const section = launched.page.locator('[data-section="acp"]')
  await expect(section).toBeVisible()
  return section
}

test('lists the registry agents with read-only install text and installs only after a confirmation', async () => {
  const launched = await launchApp(undefined, { SKRIBLY_E2E_ACP_REGISTRY: fixture })
  try {
    const section = await openRegistry(launched)
    const rows = section.locator('[data-agent]')
    await expect(rows).toHaveCount(4)
    const gemini = section.locator('[data-agent="gemini"]')
    await expect(gemini.getByTestId('acp-install-text')).toHaveText('npx -- @google/gemini-cli@0.73.0 --acp')
    await expect(section.locator('[data-agent="fast-agent"]').getByTestId('acp-install-text')).toHaveText(
      'uvx fast-agent-acp==0.10.66 -x'
    )
    await expect(section.locator('[data-agent="goose"]').getByTestId('acp-install-text')).toContainText(
      'binary release archive'
    )
    await expect(section.locator('[data-agent="goose"]').getByRole('button', { name: 'Install' })).toHaveCount(0)
    await expect(gemini.getByRole('button', { name: 'Install' })).toBeVisible()

    await gemini.getByRole('button', { name: 'Install' }).click()
    const dialog = launched.page.getByRole('dialog')
    await expect(dialog).toContainText('Install Gemini CLI?')
    await expect(dialog.locator('pre code')).toHaveText('npm install -g @google/gemini-cli@0.73.0')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(launched.page.locator('.install-chip')).toHaveCount(0)

    await section.getByRole('searchbox', { name: 'Search the registry for an agent' }).fill('goose')
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toHaveAttribute('data-agent', 'goose')

    const result = await new AxeBuilder({ page: launched.page })
      .include('[data-section="acp"]')
      .withTags(TAGS)
      .setLegacyMode()
      .analyze()
    expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([])
  } finally {
    await launched.close()
  }
})

test('says the registry could not be loaded when the network switch is on', async () => {
  const launched = await launchApp((dir) =>
    fs.writeFileSync(
      path.join(dir, 'settings.json'),
      JSON.stringify({ language: 'en', tourDone: true, theme: 'light', ...QUIET_SETTINGS, networkOff: true })
    )
  )
  try {
    const section = await openRegistry(launched)
    await expect(section.getByRole('alert')).toContainText('Could not load the ACP agent registry')
    await expect(section.locator('[data-agent]')).toHaveCount(0)
  } finally {
    await launched.close()
  }
})
