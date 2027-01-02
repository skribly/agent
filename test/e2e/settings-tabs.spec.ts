/*
 * End-to-end checks of the tabbed Settings sections in the built app: each split section renders its tabs, moves
 * selection and panel content with ArrowRight and ArrowLeft while keeping only one panel populated, opens the matching
 * section and tab from Settings search with its row visible, passes axe-core WCAG 2.0/2.1/2.2 A/AA in light and dark
 * themes, keeps unsaved project name edits across tab switches, and reveals the control-mcp and privacy-network tour
 * targets on their tour steps.
 * Run: npm run build, then npm run test:e2e -- settings-tabs
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eachSequential } from '../../src/main/sequential'
import { SETTINGS_INDEX } from '../../src/renderer/src/lib/settings-index'
import {
  SETTINGS_TABS,
  type SettingsTabDef,
  type TabbedSettingsSection
} from '../../src/renderer/src/lib/settings-tabs'
import { launchApp, openView, root, setTheme, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const SPLIT_SECTIONS = Object.keys(SETTINGS_TABS) as TabbedSettingsSection[]
const SEARCH_SECTIONS: readonly TabbedSettingsSection[] = ['agents', 'control', 'general', 'layout', 'privacy']
const enPath = path.join(root, 'src/renderer/src/i18n/en.json')
const EN: Record<string, string> = JSON.parse(fs.readFileSync(enPath, 'utf8'))

const t = (pl: string): string => EN[pl] ?? pl

let launched: Launched
let project = ''
let binDir = ''

function createClaudeStub(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-e2e-bin-'))
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(dir, 'claude.cmd'), '@echo 1.0.0\r\n')
  } else {
    const file = path.join(dir, 'claude')
    fs.writeFileSync(file, '#!/bin/sh\necho 1.0.0\n')
    fs.chmodSync(file, 0o755)
  }
  return dir
}

function seed(dir: string): void {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-settings-tabs-'))
  execFileSync('git', ['init', '-q'], { cwd: project })
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
}

function scopeFor(page: Page, section: TabbedSettingsSection): Locator {
  return section === 'projects' ? page.locator('[data-project="p1"]') : page.locator('.settings-body')
}

function settingsTabs(page: Page): Locator {
  return page.locator('.settings-body [role="tablist"]').first()
}

async function openSection(page: Page, section: string): Promise<void> {
  if (!(await page.locator('.settings-split').isVisible())) await openView(page, 'settings', 600)
  const nav = page.locator(`button[aria-labelledby^="sec-${section}-label"]`)
  await nav.click()
  await expect(nav).toHaveAttribute('aria-current', 'true')
  if (section === 'projects') {
    const card = page.locator('[data-project="p1"]')
    await expect(card).toBeVisible()
    if ((await card.locator('[role="tablist"]').count()) === 0) {
      await card.getByRole('button', { name: t('Konfiguruj') }).click()
    }
    await expect(card.locator('[role="tablist"]').first()).toBeVisible()
  }
}

async function activePanelState(scope: Locator): Promise<{ id: string; filled: number }> {
  return scope.locator('[role="tabpanel"]').evaluateAll((els) => {
    const nonEmpty = els.filter((el) => (el.textContent ?? '').trim().length > 0)
    const active = nonEmpty[0]
    return {
      id: active?.id || active?.getAttribute('aria-labelledby') || '',
      filled: nonEmpty.length
    }
  })
}

function tourTargetIndex(target: string): number {
  const source = fs.readFileSync(path.join(root, 'src/renderer/src/components/Tour.tsx'), 'utf8')
  const targets = [...source.matchAll(/\btarget:\s*'([^']+)'/g)].map((m) => m[1])
  const index = targets.indexOf(target)
  if (index < 0) throw new Error(`Tour target not found: ${target}`)
  return index
}

test.beforeAll(async () => {
  binDir = createClaudeStub()
  launched = await launchApp(seed, { PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ''}` })
})

test.afterAll(async () => {
  await launched.close()
  if (project) fs.rmSync(project, { recursive: true, force: true })
  if (binDir) fs.rmSync(binDir, { recursive: true, force: true })
})

test('every split section shows its tabs and switches panels with ArrowRight and ArrowLeft', async () => {
  const { page } = launched
  await openView(page, 'settings', 600)
  await eachSequential(SPLIT_SECTIONS, async (section) => {
    await openSection(page, section)
    const scope = scopeFor(page, section)
    const defs: readonly SettingsTabDef[] = SETTINGS_TABS[section]
    const tabs = scope.locator('[role="tablist"]').first().locator('[role="tab"]')
    await expect(tabs).toHaveCount(defs.length)
    await expect(tabs).toHaveText(defs.map((d) => t(d.label)))

    await tabs.first().click()
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => activePanelState(scope).then((s) => s.filled)).toBe(1)
    const firstState = await activePanelState(scope)
    expect(firstState.id).not.toBe('')
    const seenIds = [firstState.id]

    await tabs.first().focus()
    await eachSequential(defs.slice(1), async (_def, offset) => {
      const index = offset + 1
      await page.keyboard.press('ArrowRight')
      await expect(tabs.nth(index)).toHaveAttribute('aria-selected', 'true')
      await expect.poll(() => activePanelState(scope).then((s) => s.filled)).toBe(1)
      const state = await activePanelState(scope)
      expect(state.id).not.toBe(seenIds.at(-1))
      seenIds.push(state.id)
    })
    expect(new Set(seenIds).size).toBe(defs.length)

    const back = Array.from({ length: defs.length - 1 }, (_v, k) => defs.length - 2 - k)
    await eachSequential(back, async (index) => {
      await page.keyboard.press('ArrowLeft')
      await expect(tabs.nth(index)).toHaveAttribute('aria-selected', 'true')
      await expect.poll(() => activePanelState(scope).then((s) => s.filled)).toBe(1)
      const state = await activePanelState(scope)
      expect(state.id).toBe(seenIds[index])
    })
  })
})

test('Settings search opens the section, selects the tab and reveals the row for every indexed tab', async () => {
  const { page } = launched
  const pairs = SEARCH_SECTIONS.flatMap((section) => {
    const defs: readonly SettingsTabDef[] = SETTINGS_TABS[section]
    return defs.flatMap((tab) => {
      const entry = SETTINGS_INDEX.find((item) => item.section === section && item.tab === tab.id && !item.view)
      return entry ? [{ section, tab, entry }] : []
    })
  })
  expect(pairs.length).toBeGreaterThan(0)

  await openSection(page, 'appearance')
  await eachSequential(pairs, async ({ section, tab, entry }) => {
    const search = page.locator('.settings-search input')
    await search.fill(entry.key)
    const hit = page.locator(`button[data-setting="${entry.key}"]`)
    await expect(hit).toBeVisible()
    await hit.click()

    await expect(page.locator(`button[aria-labelledby^="sec-${section}-label"]`)).toHaveAttribute(
      'aria-current',
      'true'
    )
    const tabButton = settingsTabs(page).getByRole('tab', { name: t(tab.label), exact: true })
    await expect(tabButton).toHaveAttribute('aria-selected', 'true')

    const panel = page.locator('.settings-body [role="tabpanel"]').first()
    const label = t(entry.label)
    const row = panel
      .locator(`[id="setting-${entry.key}"]`)
      .or(panel.getByRole('button', { name: label }))
      .or(panel.getByText(label, { exact: true }))
      .first()
    await expect(row).toBeVisible()
  })
})

test('every tab of every split section passes axe in the light and the dark theme', async () => {
  const { page } = launched
  await eachSequential(['light', 'dark'] as const, async (theme) => {
    await setTheme(page, theme)
    await openView(page, 'settings', 600)
    await eachSequential(SPLIT_SECTIONS, async (section) => {
      await openSection(page, section)
      const scope = scopeFor(page, section)
      const defs: readonly SettingsTabDef[] = SETTINGS_TABS[section]
      const tabs = scope.locator('[role="tablist"]').first().locator('[role="tab"]')
      await eachSequential(defs, async (tab, index) => {
        await tabs.nth(index).click()
        await expect(tabs.nth(index)).toHaveAttribute('aria-selected', 'true')
        await expect.poll(() => activePanelState(scope).then((s) => s.filled)).toBe(1)
        const result = await new AxeBuilder({ page }).include('.settings-body').withTags(TAGS).setLegacyMode().analyze()
        const report = result.violations.map((v) => {
          const nodes = v.nodes.map((n) => `  ${n.target.join(' ')}`).join('\n')
          return `${theme} ${section}/${tab.id} ${v.id}: ${v.help}\n${nodes}`
        })
        expect(report, report.join('\n')).toEqual([])
      })
    })
  })
})

test('in Projects, an unsaved project name change survives switching tabs', async () => {
  const { page } = launched
  await openSection(page, 'projects')
  const card = page.locator('[data-project="p1"]')
  const tablist = card.locator('[role="tablist"]').first()
  await tablist.getByRole('tab', { name: t('Ogólne'), exact: true }).click()

  const nameInput = card.getByRole('textbox', { name: t('Nazwa projektu') })
  await expect(nameInput).toBeVisible()
  await nameInput.fill('demo-unsaved')

  await tablist.getByRole('tab', { name: t('Git i worktree'), exact: true }).click()
  await expect(nameInput).toHaveCount(0)

  await tablist.getByRole('tab', { name: t('Ogólne'), exact: true }).click()
  await expect(nameInput).toHaveValue('demo-unsaved')
})

test('the tour opens the control-mcp and privacy-network targets in their tabs', async () => {
  const { page } = launched
  const controlIndex = tourTargetIndex('control-mcp')
  const privacyIndex = tourTargetIndex('privacy-network')

  await openSection(page, 'control')
  await settingsTabs(page)
    .getByRole('tab', { name: t('Maszyny'), exact: true })
    .click()
  await openSection(page, 'privacy')
  await settingsTabs(page)
    .getByRole('tab', { name: t('Pliki'), exact: true })
    .click()

  await page.emulateMedia({ reducedMotion: 'reduce' })
  try {
    await page.getByRole('button', { name: t('Pomoc: przewodnik, skróty, dokumentacja') }).click()
    await page.getByRole('menuitem', { name: t('Uruchom przewodnik') }).click()
    await expect(page.getByRole('dialog')).toBeVisible()

    await eachSequential(Array.from({ length: controlIndex }), async () => {
      await page.keyboard.press('ArrowRight')
    })
    await expect(page.locator('[data-tour="control-mcp"]')).toBeVisible()
    await expect(settingsTabs(page).getByRole('tab', { name: t('API i MCP'), exact: true })).toHaveAttribute(
      'aria-selected',
      'true'
    )

    await eachSequential(Array.from({ length: privacyIndex - controlIndex }), async () => {
      await page.keyboard.press('ArrowRight')
    })
    await expect(page.locator('[data-tour="privacy-network"]')).toBeVisible()
    await expect(settingsTabs(page).getByRole('tab', { name: t('Ochrona'), exact: true })).toHaveAttribute(
      'aria-selected',
      'true'
    )

    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  } finally {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
  }
})
