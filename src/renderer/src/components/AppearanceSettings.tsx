/*
 * This component renders appearance and onboarding preferences.
 * It controls theme mode, text size, language, the guided tour, and documentation links.
 *
 * Settings, Appearance and guide: day or night, text size, accent colour, density and font, the guide and first steps.
 */
import { BookOpen, GraduationCap, Keyboard, Minus, Palette, Plus, RotateCcw, Rocket } from 'lucide-react'
import type { Settings } from '@shared/types'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { LanguageSelect } from '../i18n/LanguagePicker'
import { resetOnboarding } from './Onboarding'
import { DOCS_URL, showShortcuts, THEME_MODES, useThemeMode } from './TitleActions'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { Segmented } from '@skribly/ui/navigation'
import { tr } from '../i18n/current'
import { PrefRow, PrefSelect } from './PrefRow'

export const Row = ({ title, text, children }: { title: string; text?: string; children: React.ReactNode }) => (
  <div className="setting">
    <div className="text">
      <strong>{title}</strong>
      {text && <span>{text}</span>}
    </div>
    {children}
  </div>
)

export function AppearanceSettings({ settings }: { settings: Settings }) {
  const { saveSettings, set, setView, toast } = useApp()
  const { mode, setMode } = useThemeMode()
  const font = (size: number) => void attempt(() => saveSettings({ fontSize: Math.min(16, Math.max(12, size)) }))
  return (
    <>
      <div className="view-head">
        <div className="titles">
          <h1>Wygląd i przewodnik</h1>
          <p>
            Dzień, noc albo jak system, rozmiar tekstu i przewodnik po aplikacji. Tryb zmienisz też ikoną słońca /
            księżyca na górnym pasku.
          </p>
        </div>
      </div>
      <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }}>
        <Row title="Tryb motywu" text="„Jak system” przełącza motyw dzienny i nocny razem z ustawieniami systemu.">
          <Segmented
            label="Tryb motywu"
            size="sm"
            value={mode}
            onChange={setMode}
            options={THEME_MODES.map((m) => ({
              value: m.id,
              icon: <m.icon />,
              label: <span title={m.text}>{m.label}</span>
            }))}
          />
        </Row>
        <Row title="Rozmiar tekstu" text="Interfejs, edytor i terminale.">
          <div className="row" style={{ gap: 6 }}>
            <IconButton
              label="Mniejszy tekst"
              variant="outline"
              size="sm"
              onPress={() => font(settings.fontSize - 1)}
              isDisabled={settings.fontSize <= 12}
            >
              <Minus />
            </IconButton>
            <span style={{ minWidth: 44, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
              {settings.fontSize} px
            </span>
            <IconButton
              label="Większy tekst"
              variant="outline"
              size="sm"
              onPress={() => font(settings.fontSize + 1)}
              isDisabled={settings.fontSize >= 16}
            >
              <Plus />
            </IconButton>
            {settings.fontSize !== 13 && (
              <Tooltip content="Przywróć 13 px">
                <Button variant="ghost" size="sm" onPress={() => font(13)}>
                  <RotateCcw />
                </Button>
              </Tooltip>
            )}
          </div>
        </Row>
        <PrefSelect
          label="Kolor akcentu"
          text="Przyciski, zaznaczenia i fokus. Motyw wysokiego kontrastu zostaje przy swoim kolorze."
          setting="accent"
          value={settings.accent}
          items={[
            { id: 'theme', label: tr('Jak motyw') },
            { id: 'blue', label: tr('Niebieski') },
            { id: 'green', label: tr('Zielony') },
            { id: 'violet', label: tr('Fioletowy') },
            { id: 'teal', label: tr('Morski') },
            { id: 'magenta', label: tr('Purpurowy') }
          ]}
          onChange={(accent) => void attempt(() => saveSettings({ accent }))}
        />
        <PrefRow title="Gęstość interfejsu" text="Wysokość przycisków, pól i tekstu." setting="density">
          <Segmented
            label="Gęstość interfejsu"
            size="sm"
            value={settings.density}
            onChange={(density) => void attempt(() => saveSettings({ density }))}
            options={[
              { value: 'compact', label: 'Zwarta' },
              { value: 'comfortable', label: 'Wygodna' }
            ]}
          />
        </PrefRow>
        <PrefRow title="Krój pisma" text="Inter z pakietu Skribly albo czcionka systemu." setting="uiFont">
          <Segmented
            label="Krój pisma"
            size="sm"
            value={settings.uiFont}
            onChange={(uiFont) => void attempt(() => saveSettings({ uiFont }))}
            options={[
              { value: 'kit', label: 'Inter' },
              { value: 'system', label: 'Systemowa' }
            ]}
          />
        </PrefRow>
        <Row
          title="Język interfejsu"
          text="Dwanaście wbudowanych języków albo jak system. Zmiana działa od razu, także w menu i powiadomieniach. Więcej języków i własne tłumaczenia: Język i tłumaczenie."
        >
          <LanguageSelect
            value={settings.language || 'pl'}
            onChange={(language) => void attempt(() => saveSettings({ language }))}
          />
        </Row>
        <Row title="Motywy dzienny i nocny" text="Motywy z VS Code, Cursora i Windsurfa albo z Open VSX.">
          <Button variant="outline" onPress={() => setView('themes')}>
            <Palette /> Wybierz motywy
          </Button>
        </Row>
      </div>
      <div className="card" style={{ padding: '4px 16px' }}>
        <Row
          title="Przewodnik po aplikacji"
          text="Animowany kursor sam pokazuje najważniejsze miejsca. Strzałki przewijają kroki, Esc kończy."
        >
          <Button onPress={() => set({ tourOpen: true })}>
            <GraduationCap /> Uruchom teraz
          </Button>
        </Row>
        <Row
          title="Pokaż przewodnik przy następnym starcie"
          text={
            settings.tourDone
              ? 'Przewodnik był już pokazany.'
              : 'Przewodnik uruchomi się przy następnym starcie aplikacji.'
          }
        >
          <Button
            variant="outline"
            isDisabled={!settings.tourDone}
            onPress={() =>
              void attempt(
                () => saveSettings({ tourDone: false }),
                'Przewodnik pokaże się przy następnym uruchomieniu.'
              )
            }
          >
            <RotateCcw /> Resetuj przewodnik
          </Button>
        </Row>
        <Row
          title="Pierwsze kroki na Pulpicie"
          text="Lista startowa: projekt, tracker, agenci, skille, pierwszy agent i skróty."
        >
          <Button
            variant="outline"
            onPress={() => (resetOnboarding(), setView('home'), toast('ok', 'Pierwsze kroki są znów na Pulpicie.'))}
          >
            <Rocket /> Pokaż ponownie
          </Button>
        </Row>
        <Row title="Skróty i dokumentacja">
          <div className="row" style={{ gap: 6 }}>
            <Button variant="outline" onPress={showShortcuts}>
              <Keyboard /> Skróty
            </Button>
            <Button variant="outline" onPress={() => void api.openExternal(DOCS_URL)}>
              <BookOpen /> Dokumentacja
            </Button>
          </div>
        </Row>
      </div>
    </>
  )
}
