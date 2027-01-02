/*
 * Tab definitions and pure helpers for the split Settings sections, kept free of React and browser globals so both the
 * renderer and Node tests share one source of truth.
 */
export interface SettingsTabDef {
  readonly id: string
  readonly label: string
}

export const SETTINGS_TABS = {
  agents: [
    { id: 'agents', label: 'Agenci' },
    { id: 'models', label: 'Modele' },
    { id: 'prompts', label: 'Prompty' },
    { id: 'limits', label: 'Limity' }
  ],
  control: [
    { id: 'sessions', label: 'Sesje' },
    { id: 'machines', label: 'Maszyny' },
    { id: 'api', label: 'API i MCP' }
  ],
  general: [
    { id: 'general', label: 'Ogólne' },
    { id: 'notifications', label: 'Powiadomienia' },
    { id: 'formats', label: 'Formaty' }
  ],
  layout: [
    { id: 'sidebar', label: 'Pasek boczny' },
    { id: 'panels', label: 'Panele i czat' },
    { id: 'shortcuts', label: 'Skróty' }
  ],
  privacy: [
    { id: 'protection', label: 'Ochrona' },
    { id: 'connections', label: 'Połączenia' },
    { id: 'files', label: 'Pliki' }
  ],
  projects: [
    { id: 'general', label: 'Ogólne' },
    { id: 'git', label: 'Git i worktree' },
    { id: 'tracker', label: 'Tracker' },
    { id: 'agents', label: 'Agenci' }
  ]
} as const satisfies Record<string, readonly SettingsTabDef[]>

export type TabbedSettingsSection = keyof typeof SETTINGS_TABS
export type SettingsTabId<S extends TabbedSettingsSection = TabbedSettingsSection> =
  (typeof SETTINGS_TABS)[S][number]['id']

export interface SettingsSectionDetail {
  section: string
  tab?: string
}

export function settingsTabLabel(section: string, tab: string): string | undefined {
  if (!Object.hasOwn(SETTINGS_TABS, section)) return undefined
  const tabs: readonly SettingsTabDef[] = SETTINGS_TABS[section as TabbedSettingsSection]
  return tabs.find((t) => t.id === tab)?.label
}

export function parseSettingsSectionDetail(detail: unknown): SettingsSectionDetail | undefined {
  if (typeof detail === 'string') return detail ? { section: detail } : undefined
  if (detail && typeof detail === 'object' && 'section' in detail) {
    const { section, tab } = detail as { section?: unknown; tab?: unknown }
    if (typeof section === 'string' && section) {
      return { section, tab: typeof tab === 'string' && tab ? tab : undefined }
    }
  }
  return undefined
}
