/*
 * Shared tab strip for long Settings sections: wraps @skribly/ui's Tabs and TabPanel, remembers each section's last
 * selected tab in localStorage, responds to external section/tab events and mounts only the active panel's content.
 * An optional scope separates remembered tabs and DOM ids when several strips belong to the same section.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { TabPanel, Tabs } from '@skribly/ui/navigation'
import { tr } from '../i18n/current'
import {
  parseSettingsSectionDetail,
  readSettingsTab,
  rememberSettingsTab,
  SETTINGS_SECTION_EVENT,
  SETTINGS_TABS,
  type SettingsTabDef,
  type SettingsTabId,
  type TabbedSettingsSection
} from '../lib/settings-section'

export function SettingsTabs<S extends TabbedSettingsSection>({
  section,
  scope,
  label,
  panels
}: {
  section: S
  scope?: string
  label: string
  panels: Record<SettingsTabId<S>, ReactNode>
}) {
  const defs: readonly SettingsTabDef[] = SETTINGS_TABS[section]
  const storageKey = scope ? `${section}:${scope}` : section
  const first = defs[0]?.id ?? ''
  const valid = (id?: string): id is SettingsTabId<S> => Boolean(id && defs.some((t) => t.id === id))
  const read = () => {
    const saved = readSettingsTab(storageKey)
    return valid(saved) ? saved : first
  }
  const [selected, setSelected] = useState<string>(read)
  const [seenKey, setSeenKey] = useState(storageKey)
  if (storageKey !== seenKey) {
    setSeenKey(storageKey)
    setSelected(read())
  }
  const active = valid(selected) ? selected : first
  const keyOf = (id: string) => (scope ? `${scope}:${id}` : id)
  const idOf = (key: string) => (scope && key.startsWith(`${scope}:`) ? key.slice(scope.length + 1) : key)
  const safeScope = scope ? scope.replace(/[^a-zA-Z0-9_-]/g, '_') : undefined

  useEffect(() => {
    const list: readonly SettingsTabDef[] = SETTINGS_TABS[section]
    const onSection = (event: Event) => {
      const detail = parseSettingsSectionDetail((event as CustomEvent<unknown>).detail)
      if (!detail || detail.section !== storageKey || !detail.tab) return
      const tab = detail.tab
      if (!list.some((t) => t.id === tab)) return
      setSelected(tab)
      rememberSettingsTab(storageKey, tab)
    }
    window.addEventListener(SETTINGS_SECTION_EVENT, onSection)
    return () => window.removeEventListener(SETTINGS_SECTION_EVENT, onSection)
  }, [section, storageKey])

  return (
    <Tabs
      id={safeScope ? `settings-tabs-${section}-${safeScope}` : undefined}
      label={tr(label)}
      tabs={defs.map(({ id, label: tabLabel }) => ({ id: keyOf(id), label: tr(tabLabel) }))}
      selectedKey={keyOf(active)}
      onSelectionChange={(key) => {
        const next = idOf(String(key))
        if (!valid(next)) return
        setSelected(next)
        rememberSettingsTab(storageKey, next)
      }}
    >
      {defs.map((t) => (
        <TabPanel key={keyOf(t.id)} id={keyOf(t.id)}>
          {t.id === active ? panels[t.id as SettingsTabId<S>] : null}
        </TabPanel>
      ))}
    </Tabs>
  )
}
