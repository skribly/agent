/*
 * Provides title bar actions for theme selection and help.
 * It is used by the main renderer layout to expose navigation and documentation links.
 * The theme switch offers the four sk-theme values of @skribly/ui (day, night, high contrast, system) and cycles
 * through them in that order; the help menu starts the guide, scrolls to the shortcuts in the Help view, opens the help
 * centre in the language of the interface, the documentation and the Help view, and opens the About and authors section
 * of Settings. Both are the kit's DropdownMenu (React Aria: arrow keys move, Enter or Space picks, typing jumps to an item, Escape closes and focus
 * goes back to the button).
 */

import {
  AppWindow,
  BookOpen,
  CircleHelp,
  Contrast,
  GraduationCap,
  Info,
  Keyboard,
  LifeBuoy,
  Monitor,
  Moon,
  Palette,
  Sun,
  type LucideIcon
} from 'lucide-react'
import { useMemo } from 'react'
import { resolveTheme } from '@shared/themes'
import type { ThemeChoice } from '@shared/types'
import { scrollMotion } from '../lib/accessibility'
import { api } from '../lib/api'
import { helpCentreUrl } from '../lib/help-centre'
import { openSettingsSection } from '../lib/settings-section'
import { attempt, useApp } from '../store/app'
import { useI18n } from '../i18n'
import { IconButton } from '@skribly/ui/actions'
import { DropdownMenu, MenuCheckItem, MenuItem, MenuLabel } from '@skribly/ui/overlays'

export const DOCS_URL = 'https://github.com/skribly/agent/tree/main/.docs'

export const THEME_MODES: Array<{ id: ThemeChoice; label: string; icon: LucideIcon; text: string }> = [
  { id: 'light', label: 'Dzień', icon: Sun, text: 'Zawsze jasny motyw' },
  { id: 'dark', label: 'Noc', icon: Moon, text: 'Zawsze ciemny motyw' },
  { id: 'contrast', label: 'Wysoki kontrast', icon: Contrast, text: 'Czarne tło, biały tekst i żółty akcent' },
  { id: 'system', label: 'Jak system', icon: Monitor, text: 'Dzień, noc albo wysoki kontrast według ustawień systemu' }
]

export function useThemeMode() {
  const { settings, systemDark, systemContrast, saveSettings } = useApp()
  const mode: ThemeChoice = settings?.theme || 'system'
  const resolved = resolveTheme(mode, systemDark, systemContrast)
  const dark = resolved !== 'light'
  const setMode = (theme: ThemeChoice) => void attempt(() => saveSettings({ theme }))
  const next = THEME_MODES[(THEME_MODES.findIndex((m) => m.id === mode) + 1) % THEME_MODES.length]
  const cycle = () => setMode(next.id)
  return { mode, resolved, dark, setMode, cycle }
}

export function showShortcuts() {
  useApp.getState().setView('help')
  setTimeout(
    () => document.getElementById('shortcuts')?.scrollIntoView({ behavior: scrollMotion(), block: 'start' }),
    120
  )
}

export function ThemeToggle() {
  const { mode, resolved, setMode } = useThemeMode()
  const { setView } = useApp()
  const Icon = mode === 'system' ? Monitor : resolved === 'contrast' ? Contrast : resolved === 'dark' ? Moon : Sun
  const selected = useMemo(() => new Set([mode]), [mode])
  return (
    <DropdownMenu
      trigger={
        <IconButton
          label={`Motyw: ${THEME_MODES.find((m) => m.id === mode)?.label.toLowerCase()} — zmień dzień / noc`}
          size="sm"
          className="title-btn"
        >
          <Icon />
        </IconButton>
      }
    >
      <MenuLabel
        label="Tryb motywu"
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={selected}
        onSelectionChange={(keys) => {
          const [next] = keys === 'all' ? [] : [...keys]
          if (next !== undefined) setMode(String(next) as ThemeChoice)
        }}
      >
        {THEME_MODES.map((m) => (
          <MenuCheckItem key={m.id} id={m.id} description={m.text} textValue={m.label}>
            <span className="row" style={{ gap: 8 }}>
              <m.icon size={15} /> {m.label}
            </span>
          </MenuCheckItem>
        ))}
      </MenuLabel>
      <MenuLabel label="Motywy">
        <MenuItem id="themes" icon={<Palette size={15} />} onAction={() => setView('themes')}>
          Więcej motywów (VS Code, Cursor)…
        </MenuItem>
      </MenuLabel>
    </DropdownMenu>
  )
}

export function HelpMenu() {
  const { set, setView } = useApp()
  return (
    <DropdownMenu
      trigger={
        <IconButton label="Pomoc: przewodnik, skróty, dokumentacja" size="sm" className="title-btn">
          <CircleHelp />
        </IconButton>
      }
    >
      <MenuItem id="tour" icon={<GraduationCap size={15} />} onAction={() => set({ tourOpen: true })}>
        Uruchom przewodnik
      </MenuItem>
      <MenuItem id="shortcuts" icon={<Keyboard size={15} />} onAction={showShortcuts}>
        Skróty klawiszowe
      </MenuItem>
      <MenuItem
        id="answers"
        icon={<LifeBuoy size={15} />}
        onAction={() => void api.openExternal(helpCentreUrl(useI18n.getState().lang))}
      >
        Centrum pomocy
      </MenuItem>
      <MenuItem id="docs" icon={<BookOpen size={15} />} onAction={() => void api.openExternal(DOCS_URL)}>
        Dokumentacja
      </MenuItem>
      <MenuItem id="help" icon={<AppWindow size={15} />} onAction={() => setView('help')}>
        Pomoc i opis widoków
      </MenuItem>
      <MenuItem id="about" icon={<Info size={15} />} onAction={() => openSettingsSection('about', setView)}>
        O aplikacji i autorzy
      </MenuItem>
    </DropdownMenu>
  )
}
