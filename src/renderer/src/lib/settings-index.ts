/*
 * The index behind the search field of Settings: every stored setting with the title it has on screen and the section
 * that holds it. A match looks at the title in the interface language and in Polish, the section name and the key, so
 * "tray", "zasobnik" or "formats.date" all find their row. The keys follow .docs/reference/settings.md; a new setting
 * joins this list, the reference page and, when it is a person's choice, src/shared/preferences.ts. A setting whose
 * control lives in another view names that view, and the search opens it there.
 */
import { EXPERIMENTAL_FEATURES } from '../../../shared/settings-experimental'
import { tr } from '../i18n/current'

export interface SettingEntry {
  key: string
  label: string
  section: string
  tab?: string
  view?: 'themes'
}

export const SETTINGS_INDEX: SettingEntry[] = [
  { key: 'theme', label: 'Tryb motywu', section: 'appearance' },
  { key: 'fontSize', label: 'Rozmiar tekstu', section: 'appearance' },
  { key: 'accent', label: 'Kolor akcentu', section: 'appearance' },
  { key: 'density', label: 'Gęstość interfejsu', section: 'appearance' },
  { key: 'uiFont', label: 'Krój pisma', section: 'appearance' },
  { key: 'language', label: 'Język interfejsu', section: 'language' },
  { key: 'lightTheme', label: 'Motywy dzienny i nocny', section: 'appearance' },
  { key: 'darkTheme', label: 'Motywy dzienny i nocny', section: 'appearance' },
  { key: 'customThemes', label: 'Motywy z edytorów i Open VSX', section: 'appearance', view: 'themes' },
  { key: 'tourDone', label: 'Pokaż przewodnik przy następnym starcie', section: 'appearance' },
  { key: 'accessibility', label: 'Dostępność', section: 'accessibility' },
  { key: 'startupView', label: 'Widok na start', section: 'layout', tab: 'sidebar' },
  { key: 'sidebar.docked', label: 'Panel boczny przypięty na start', section: 'layout', tab: 'sidebar' },
  { key: 'sidebar.labels', label: 'Podpisy pod ikonami paska', section: 'layout', tab: 'sidebar' },
  { key: 'sidebar.width', label: 'Szerokość panelu bocznego', section: 'layout', tab: 'sidebar' },
  { key: 'sidebar.hidden', label: 'Widoki w pasku bocznym', section: 'layout', tab: 'sidebar' },
  { key: 'panels.perTab', label: 'Panele w jednej karcie', section: 'layout', tab: 'panels' },
  { key: 'panels.split', label: 'Nowy panel staje', section: 'layout', tab: 'panels' },
  { key: 'panels.dockAtStart', label: 'Panel agenta na start', section: 'layout', tab: 'panels' },
  { key: 'panels.dockWidth', label: 'Szerokość panelu agenta', section: 'layout', tab: 'panels' },
  { key: 'chatOpensAt', label: 'Czat otwiera się', section: 'layout', tab: 'panels' },
  { key: 'chatWidth', label: 'Szerokość czatu', section: 'layout', tab: 'panels' },
  { key: 'shortcuts.palette', label: 'Paleta poleceń', section: 'layout', tab: 'shortcuts' },
  { key: 'shortcuts.dock', label: 'Panel agenta', section: 'layout', tab: 'shortcuts' },
  { key: 'shortcuts.inbox', label: 'Skrzynka uwagi', section: 'layout', tab: 'shortcuts' },
  { key: 'shortcuts.sidebar', label: 'Zwiń lub rozwiń pasek boczny', section: 'layout', tab: 'shortcuts' },
  { key: 'shortcuts.viewDigits', label: 'Widoki pod cyframi', section: 'layout', tab: 'shortcuts' },
  { key: 'trackerWatch', label: 'Śledź zmiany w trackerze', section: 'trackers' },
  { key: 'defaultAgent', label: 'Agent domyślny', section: 'agents', tab: 'agents' },
  { key: 'autoUpdateAgents', label: 'Aktualizuj CLI agentów automatycznie', section: 'agents', tab: 'agents' },
  { key: 'defaultModels', label: 'Domyślny model', section: 'agents', tab: 'models' },
  { key: 'prompts.suggestions', label: 'Podpowiedzi promptów', section: 'agents', tab: 'prompts' },
  { key: 'prompts.library', label: 'Zapisane prompty', section: 'agents', tab: 'prompts' },
  { key: 'stageModels', label: 'Modele według rozmiaru zadania', section: 'agents', tab: 'models' },
  { key: 'startQueueLimit', label: 'Ile sesji startuje naraz', section: 'agents', tab: 'limits' },
  { key: 'compactAt', label: 'Proponuj kompaktowanie od', section: 'agents', tab: 'limits' },
  { key: 'autoCompact', label: 'Kompaktuj sam', section: 'agents', tab: 'limits' },
  { key: 'concurrencyPools', label: 'Pule równoległości', section: 'agents', tab: 'limits' },
  { key: 'customAgents', label: 'Własni agenci', section: 'agents', tab: 'agents' },
  { key: 'acpRegistry', label: 'Rejestr agentów ACP', section: 'acp' },
  { key: 'cost', label: 'Pokazuj koszt', section: 'cost' },
  { key: 'cost.limits', label: 'Limity abonamentu w górnym pasku', section: 'cost' },
  { key: 'cost.brake', label: 'Wstrzymuj automatyczną pracę przy niskim limicie Claude', section: 'cost' },
  { key: 'restoreSessions', label: 'Odtwarzaj sesje po restarcie', section: 'control', tab: 'sessions' },
  { key: 'keepSessions', label: 'Agenci działają dalej po restarcie', section: 'control', tab: 'sessions' },
  { key: 'settleAfterDays', label: 'Załatwiaj sesje bez aktywności', section: 'control', tab: 'sessions' },
  { key: 'remindAfterDays', label: 'Przypominaj o zostawionych sesjach', section: 'control', tab: 'sessions' },
  { key: 'settleMerged', label: 'Załatwiaj sesje po scaleniu pull requesta', section: 'control', tab: 'sessions' },
  { key: 'worktreesDir', label: 'Katalog worktree', section: 'control', tab: 'sessions' },
  { key: 'machines', label: 'Maszyny SSH', section: 'control', tab: 'machines' },
  { key: 'controlApi', label: 'Lokalne API sterowania', section: 'control', tab: 'api' },
  { key: 'editor', label: 'Edytor kodu', section: 'general', tab: 'general' },
  { key: 'notifications', label: 'Powiadomienia', section: 'general', tab: 'notifications' },
  { key: 'notifyEvents.blocked', label: 'Gdy agent czeka na decyzję', section: 'general', tab: 'notifications' },
  { key: 'notifyEvents.done', label: 'Gdy agent skończy turę', section: 'general', tab: 'notifications' },
  { key: 'notifyEvents.toasts', label: 'Komunikaty w oknie', section: 'general', tab: 'notifications' },
  { key: 'quiet.sound', label: 'Dźwięk powiadomień', section: 'general', tab: 'notifications' },
  { key: 'quiet.mutedAgents', label: 'Wyciszeni agenci', section: 'general', tab: 'notifications' },
  { key: 'quiet.mutedProjects', label: 'Wyciszone projekty', section: 'general', tab: 'notifications' },
  { key: 'tray.show', label: 'Ikona w zasobniku', section: 'general', tab: 'general' },
  {
    key: 'tray.closeToTray',
    label: 'Zamknięte okno zostawia aplikację w zasobniku',
    section: 'general',
    tab: 'general'
  },
  { key: 'formats.date', label: 'Format daty', section: 'general', tab: 'formats' },
  { key: 'formats.time', label: 'Format godziny', section: 'general', tab: 'formats' },
  { key: 'formats.number', label: 'Format liczb', section: 'general', tab: 'formats' },
  { key: 'searchEngine', label: 'Wyszukiwarka w przeglądarce aplikacji', section: 'general', tab: 'general' },
  { key: 'skillsRepoUrl', label: 'Repozytorium skilli', section: 'skills' },
  { key: 'shareBrowserWithAgents', label: 'Udostępnij przeglądarkę agentom', section: 'browser' },
  { key: 'cdpPort', label: 'Port', section: 'browser' },
  { key: 'docker', label: 'Monitorowanie kontenerów', section: 'docker' },
  { key: 'agentGuard', label: 'Włącz strażnika', section: 'guard' },
  {
    key: 'maskPrivate',
    label: 'Ukryj dane prywatne na czas udostępniania ekranu',
    section: 'privacy',
    tab: 'protection'
  },
  { key: 'networkOff', label: 'Bez połączeń sieciowych aplikacji', section: 'privacy', tab: 'protection' },
  {
    key: 'systemCertificates',
    label: 'Zaufaj magazynowi certyfikatów systemu',
    section: 'privacy',
    tab: 'protection'
  },
  { key: 'autoUpdate', label: 'Aktualizuj automatycznie', section: 'updates' },
  { key: 'updateChannel', label: 'Wersje testowe (beta)', section: 'updates' },
  ...EXPERIMENTAL_FEATURES.map((f) => ({ key: f.setting, label: f.title, section: 'experimental' }))
]

const fold = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\u0142/g, 'l')

export function searchSettings(query: string, sectionLabel: (id: string) => string): SettingEntry[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return SETTINGS_INDEX.filter((entry) => {
    const hay = fold([entry.key, entry.label, tr(entry.label), sectionLabel(entry.section)].join(' '))
    return words.every((w) => hay.includes(w))
  })
}
