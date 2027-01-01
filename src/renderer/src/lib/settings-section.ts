/*
 * Shared tab definitions and navigation helpers for the Settings view: opens one section (and optionally one tab inside
 * it) from anywhere in the renderer by saving the choice in localStorage for a view that mounts now and dispatching one
 * custom event for a Settings view or tab strip that is already open.
 */
import type { ViewId } from '../store/app'
import type { SettingsSectionDetail } from './settings-tabs'

export {
  parseSettingsSectionDetail,
  SETTINGS_TABS,
  settingsTabLabel,
  type SettingsSectionDetail,
  type SettingsTabDef,
  type SettingsTabId,
  type TabbedSettingsSection
} from './settings-tabs'

export const SETTINGS_SECTION_EVENT = 'skribly:settings-section'

const saveLocal = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value)
  } catch {
    return
  }
}

export const settingsTabKey = (section: string): string => `skribly.settings.tab.${section}`

export function readSettingsTab(section: string): string | undefined {
  try {
    return localStorage.getItem(settingsTabKey(section)) || undefined
  } catch {
    return undefined
  }
}

export function rememberSettingsTab(section: string, tab: string): void {
  saveLocal(settingsTabKey(section), tab)
}

export function selectSettingsTab(section: string, tab: string): void {
  rememberSettingsTab(section, tab)
  window.dispatchEvent(new CustomEvent<SettingsSectionDetail>(SETTINGS_SECTION_EVENT, { detail: { section, tab } }))
}

export function openSettingsSection(section: string, setView: (view: ViewId) => void, tab?: string): void {
  saveLocal('skribly.settings', section)
  if (tab) rememberSettingsTab(section, tab)
  setView('settings')
  window.dispatchEvent(
    new CustomEvent<SettingsSectionDetail>(SETTINGS_SECTION_EVENT, { detail: tab ? { section, tab } : { section } })
  )
}
