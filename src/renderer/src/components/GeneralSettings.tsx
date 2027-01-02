/*
 * Settings → Edytor i powiadomienia: editor, language, tray, search engine, links to appearance and the tour,
 * notifications and mutes, and date, time and number formats, grouped into tabs.
 */
import { engineName, SEARCH_ENGINES } from '@shared/browser-search'
import { activeProjects } from '@shared/project-archive'
import type { Settings } from '@shared/types'
import { Button } from '@skribly/ui/actions'
import { tr } from '../i18n/current'
import { LanguageSelect } from '../i18n/LanguagePicker'
import { attempt, useApp } from '../store/app'
import { PrefRow, PrefSelect } from './PrefRow'
import { Head, MuteList, Option } from './settings-rows'
import { SettingsTabs } from './SettingsTabs'
import { Choice, Switch } from './ui'

export function GeneralSettings({ settings }: { settings: Settings }) {
  const { saveSettings, setView, set, agents, projects } = useApp()
  const save = (patch: Partial<Settings>) => void attempt(() => saveSettings(patch))
  return (
    <>
      <Head
        title="Edytor i powiadomienia"
        text="Gdzie otwierać pliki, kiedy Cię powiadamiać i w jakim języku mówi aplikacja."
      />
      <SettingsTabs
        section="general"
        label="Edytor i powiadomienia"
        panels={{
          general: (
            <div className="card" style={{ padding: '4px 16px' }}>
              <Option
                title="Edytor kodu"
                text="Pliki z widoków Kod, Audyty i Skille otwierają się w nim. Polecenie edytora musi być w PATH albo w standardowym katalogu aplikacji."
              >
                <Choice
                  label="Edytor kodu"
                  value={settings.editor}
                  onChange={(editor: Settings['editor']) => save({ editor })}
                  options={[
                    { value: 'vscode', label: 'VS Code' },
                    { value: 'cursor', label: 'Cursor' },
                    { value: 'windsurf', label: 'Windsurf' },
                    { value: 'none', label: 'Domyślna aplikacja systemu' }
                  ]}
                />
              </Option>
              <Option
                stacked
                title="Język interfejsu"
                text="Wbudowane języki działają bez internetu, „Jak system” wybiera język systemu. Zmiana działa od razu w całej aplikacji, także w menu i powiadomieniach. Własne tłumaczenia: Język i tłumaczenie."
              >
                <LanguageSelect value={settings.language || 'pl'} onChange={(language) => save({ language })} />
              </Option>
              <PrefRow
                title="Ikona w zasobniku"
                text="Ikona w pasku menu albo w zasobniku systemu, z licznikiem i menu."
                setting="tray"
                field="show"
              >
                <Switch
                  on={settings.tray.show}
                  onChange={(show) => save({ tray: { ...settings.tray, show } })}
                  label="Ikona w zasobniku"
                />
              </PrefRow>
              <PrefRow
                title="Zamknięte okno zostawia aplikację w zasobniku"
                text="Windows i Linux: agenci pracują dalej po zamknięciu okna. Na macOS aplikacja zostaje zawsze."
                setting="tray"
                field="closeToTray"
              >
                <Switch
                  on={settings.tray.closeToTray}
                  disabled={!settings.tray.show}
                  onChange={(closeToTray) => save({ tray: { ...settings.tray, closeToTray } })}
                  label="Zamknięte okno zostawia aplikację w zasobniku"
                />
              </PrefRow>
              <PrefSelect
                label="Wyszukiwarka w przeglądarce aplikacji"
                setting="searchEngine"
                value={settings.searchEngine}
                items={SEARCH_ENGINES.map((id) => ({ id, label: engineName(id) }))}
                onChange={(searchEngine) => save({ searchEngine })}
              />
              <Option
                title="Motyw i rozmiar tekstu"
                text="Motywy z VS Code, Cursora i Open VSX, tryb dzień / noc i rozmiar tekstu."
              >
                <Button variant="outline" onPress={() => setView('themes')}>
                  Otwórz Wygląd
                </Button>
              </Option>
              <Option
                title="Przewodnik po aplikacji"
                text="Animowany przewodnik, w którym kursor sam pokazuje najważniejsze miejsca."
              >
                <Button variant="outline" onPress={() => set({ tourOpen: true })}>
                  Uruchom
                </Button>
              </Option>
            </div>
          ),
          notifications: (
            <div className="card" style={{ padding: '4px 16px' }}>
              <Option
                title="Powiadomienia"
                text="Powiadomienie systemowe, gdy agent skończy pracę albo czeka na Twoją odpowiedź. Kliknięcie przenosi do jego okna."
              >
                <Switch
                  on={settings.notifications}
                  onChange={(notifications) => save({ notifications })}
                  label="Powiadomienia"
                />
              </Option>
              <Option
                title="Dźwięk powiadomień"
                text="Domyślnie powiadomienie jest ciche. Powiadomienie pojawia się tylko wtedy, gdy nie patrzysz na sesję: okno jest w tle albo jej panelu nie widać."
              >
                <Switch
                  on={settings.quiet.sound}
                  onChange={(sound) => save({ quiet: { ...settings.quiet, sound } })}
                  label="Dźwięk powiadomień"
                />
              </Option>
              <PrefRow title="Gdy agent czeka na decyzję" setting="notifyEvents" field="blocked">
                <Switch
                  on={settings.notifyEvents.blocked}
                  onChange={(blocked) => save({ notifyEvents: { ...settings.notifyEvents, blocked } })}
                  label="Gdy agent czeka na decyzję"
                />
              </PrefRow>
              <PrefRow title="Gdy agent skończy turę" setting="notifyEvents" field="done">
                <Switch
                  on={settings.notifyEvents.done}
                  onChange={(done) => save({ notifyEvents: { ...settings.notifyEvents, done } })}
                  label="Gdy agent skończy turę"
                />
              </PrefRow>
              <PrefRow
                title="Komunikaty w oknie"
                text="Krótki komunikat w rogu okna, gdy sesja poza ekranem czeka albo skończy."
                setting="notifyEvents"
                field="toasts"
              >
                <Switch
                  on={settings.notifyEvents.toasts}
                  onChange={(toasts) => save({ notifyEvents: { ...settings.notifyEvents, toasts } })}
                  label="Komunikaty w oknie"
                />
              </PrefRow>
              <Option
                stacked
                title="Wyciszeni agenci"
                text="Sesje zaznaczonych agentów nie wysyłają powiadomień systemowych. Nadal trafiają do skrzynki uwagi."
              >
                <MuteList
                  label="Wyciszeni agenci"
                  items={[
                    ...agents.map((a) => ({ id: a.id as string, name: a.name })),
                    ...settings.customAgents.map((c) => ({ id: `custom:${c.id}`, name: c.name }))
                  ]}
                  muted={settings.quiet.mutedAgents}
                  onChange={(mutedAgents) => save({ quiet: { ...settings.quiet, mutedAgents } })}
                />
              </Option>
              <Option
                stacked
                title="Wyciszone projekty"
                text="Sesje z zaznaczonych projektów nie wysyłają powiadomień systemowych. Kilka powiadomień w ciągu paru sekund łączy się w jedno, które otwiera skrzynkę uwagi."
              >
                <MuteList
                  label="Wyciszone projekty"
                  items={activeProjects(projects).map((p) => ({ id: p.id, name: p.name }))}
                  muted={settings.quiet.mutedProjects}
                  onChange={(mutedProjects) => save({ quiet: { ...settings.quiet, mutedProjects } })}
                />
              </Option>
            </div>
          ),
          formats: (
            <div className="card" style={{ padding: '4px 16px' }}>
              <PrefSelect
                label="Format daty"
                setting="formats"
                field="date"
                value={settings.formats.date}
                items={[
                  { id: 'auto', label: tr('Jak język interfejsu') },
                  { id: 'dmy', label: '31.12.2026' },
                  { id: 'mdy', label: '12/31/2026' },
                  { id: 'iso', label: '2026-12-31 (ISO)' }
                ]}
                onChange={(date) => save({ formats: { ...settings.formats, date } })}
              />
              <PrefSelect
                label="Format godziny"
                setting="formats"
                field="time"
                value={settings.formats.time}
                items={[
                  { id: 'auto', label: tr('Jak język interfejsu') },
                  { id: 'h23', label: tr('24-godzinny') },
                  { id: 'h12', label: tr('12-godzinny') }
                ]}
                onChange={(time) => save({ formats: { ...settings.formats, time } })}
              />
              <PrefSelect
                label="Format liczb"
                text="Pełne liczby, na przykład tokeny i zasoby. Skrócone wartości zostają w języku interfejsu."
                setting="formats"
                field="number"
                value={settings.formats.number}
                items={[
                  { id: 'auto', label: tr('Jak język interfejsu') },
                  { id: 'space', label: '1 234,5' },
                  { id: 'comma', label: '1,234.5' },
                  { id: 'dot', label: '1.234,5' },
                  { id: 'apostrophe', label: "1'234.5" }
                ]}
                onChange={(number) => save({ formats: { ...settings.formats, number } })}
              />
            </div>
          )
        }}
      />
    </>
  )
}
