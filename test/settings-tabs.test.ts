/*
 * Unit checks for the split Settings sections: verifies that SETTINGS_TABS defines valid unique tabs for all six
 * sections, every SETTINGS_INDEX entry in a split section names an existing tab, Tour.tsx steps and openSettingsSection
 * callers only reference real tabs, and custom-event detail payloads parse cleanly.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { SETTINGS_INDEX } from '../src/renderer/src/lib/settings-index'
import {
  parseSettingsSectionDetail,
  SETTINGS_TABS,
  settingsTabLabel,
  type SettingsTabDef,
  type TabbedSettingsSection
} from '../src/renderer/src/lib/settings-tabs'

const RENDERER_SRC = path.resolve(__dirname, '../src/renderer/src')

const SPLIT_SECTIONS = Object.keys(SETTINGS_TABS) as TabbedSettingsSection[]

function hasTab(section: string, tab: string): boolean {
  if (!Object.hasOwn(SETTINGS_TABS, section)) return false
  const tabs: readonly SettingsTabDef[] = SETTINGS_TABS[section as TabbedSettingsSection]
  return tabs.some((t) => t.id === tab)
}

function walkSourceFiles(dir: string): string[] {
  const found: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) found.push(...walkSourceFiles(full))
    else if (entry.isFile() && /\.(?:ts|tsx)$/.test(entry.name)) found.push(full)
  }
  return found
}

function extractTourSteps(source: string): Array<{ section: string; tab?: string }> {
  const steps: Array<{ section: string; tab?: string }> = []
  for (const match of source.matchAll(/\{[^{}]*\bsection:\s*'([^']+)'[^{}]*\}/g)) {
    const block = match[0]
    const section = match[1]
    const tab = /\btab:\s*'([^']+)'/.exec(block)?.[1]
    steps.push({ section, tab })
  }
  return steps
}

function extractOpenSettingsCalls(file: string, source: string): Array<{ file: string; section: string; tab: string }> {
  const calls: Array<{ file: string; section: string; tab: string }> = []
  for (const match of source.matchAll(/\bopenSettingsSection\s*\(\s*'([^']+)'\s*,\s*[^,)]+,\s*'([^']+)'\s*\)/g)) {
    calls.push({ file, section: match[1], tab: match[2] })
  }
  for (const wrap of source.matchAll(/\bconst\s+(\w+)\s*=\s*\([^)]*\)\s*=>\s*openSettingsSection\s*\(/g)) {
    const re = new RegExp(`\\b${wrap[1]}\\s*\\(\\s*'([^']+)'\\s*,\\s*'([^']+)'\\s*\\)`, 'g')
    for (const match of source.matchAll(re)) {
      calls.push({ file, section: match[1], tab: match[2] })
    }
  }
  return calls
}

describe('SETTINGS_TABS', () => {
  it('defines unique non-empty tabs for all six split sections', () => {
    expect([...SPLIT_SECTIONS].toSorted()).toEqual(['agents', 'control', 'general', 'layout', 'privacy', 'projects'])
    for (const section of SPLIT_SECTIONS) {
      const tabs: readonly SettingsTabDef[] = SETTINGS_TABS[section]
      expect(tabs.length).toBeGreaterThanOrEqual(2)
      const ids = tabs.map((t) => t.id)
      expect(new Set(ids).size).toBe(ids.length)
      for (const tab of tabs) {
        expect(tab.id.trim().length).toBeGreaterThan(0)
        expect(tab.label.trim().length).toBeGreaterThan(0)
        expect(settingsTabLabel(section, tab.id)).toBe(tab.label)
      }
    }
    expect(settingsTabLabel('appearance', 'general')).toBeUndefined()
    expect(settingsTabLabel('agents', 'unknown')).toBeUndefined()
  })
})

describe('SETTINGS_INDEX tabs', () => {
  it('assigns a valid tab to every entry in a split section and uses only known tabs', () => {
    const missing = SETTINGS_INDEX.filter(
      (entry) => !entry.view && Object.hasOwn(SETTINGS_TABS, entry.section) && !entry.tab
    ).map((entry) => `${entry.section}:${entry.key}`)
    const invalid = SETTINGS_INDEX.filter((entry) => entry.tab && !hasTab(entry.section, entry.tab)).map(
      (entry) => `${entry.key} (${entry.section}/${entry.tab})`
    )
    expect(missing).toEqual([])
    expect(invalid).toEqual([])
  })
})

describe('Tour and openSettingsSection tab references', () => {
  it('uses existing tabs in Tour.tsx for every split section step', () => {
    const tourSource = fs.readFileSync(path.join(RENDERER_SRC, 'components/Tour.tsx'), 'utf8')
    const steps = extractTourSteps(tourSource)
    expect(steps.filter((s) => Boolean(s.tab)).length).toBeGreaterThanOrEqual(2)
    const missing = steps.filter((s) => Object.hasOwn(SETTINGS_TABS, s.section) && !s.tab).map((s) => s.section)
    const invalid = steps.filter((s) => s.tab && !hasTab(s.section, s.tab)).map((s) => `${s.section}/${s.tab}`)
    expect(missing).toEqual([])
    expect(invalid).toEqual([])
  })

  it('uses existing tabs in every caller of openSettingsSection', () => {
    const files = walkSourceFiles(RENDERER_SRC).filter(
      (file) => !file.endsWith(path.join('lib', 'settings-section.ts'))
    )
    const calls = files.flatMap((file) =>
      extractOpenSettingsCalls(path.relative(RENDERER_SRC, file), fs.readFileSync(file, 'utf8'))
    )
    expect(calls.length).toBeGreaterThanOrEqual(5)
    const invalid = calls.filter((c) => !hasTab(c.section, c.tab)).map((c) => `${c.file}: ${c.section}/${c.tab}`)
    expect(invalid).toEqual([])
  })
})

describe('parseSettingsSectionDetail', () => {
  it('parses string and object payloads and rejects empty or malformed values', () => {
    expect(parseSettingsSectionDetail('agents')).toEqual({ section: 'agents' })
    expect(parseSettingsSectionDetail({ section: 'control' })).toEqual({ section: 'control', tab: undefined })
    expect(parseSettingsSectionDetail({ section: 'control', tab: 'api' })).toEqual({ section: 'control', tab: 'api' })
    expect(parseSettingsSectionDetail({ section: 'control', tab: '' })).toEqual({ section: 'control', tab: undefined })
    expect(parseSettingsSectionDetail('')).toBeUndefined()
    expect(parseSettingsSectionDetail({ section: '' })).toBeUndefined()
    expect(parseSettingsSectionDetail(null)).toBeUndefined()
    expect(parseSettingsSectionDetail(42)).toBeUndefined()
  })
})
