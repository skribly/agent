/*
 * This component renders the reader settings of the application interface.
 * It offers the switches of the accessibility panel of the Skribly sites, with the same names, values and order.
 *
 * Settings, Accessibility: text size, then the colour modes (Display: grayscale, high contrast, inverted colours,
 * light background, one at a time) and the reading options (Reading: underline links, readable font, stop
 * animations, strong focus), then the reset. The values are applied to the root element by App through
 * lib/accessibility.ts. Buttons use aria-disabled, not disabled, because a disabled button drops keyboard focus the
 * moment the last step is reached. Each switch sits inside a label so the whole row is the target and the keyboard
 * works without extra code (the kit Switch is that label); a colour mode switch turns the other colour modes off, as on the sites.
 */
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { useId } from 'react'
import { DEFAULT_ACCESSIBILITY, stepSize, TEXT_SIZES, toggleOption } from '@shared/accessibility'
import type { AccessibilitySettings as Preferences, Settings } from '@shared/types'
import { attempt, useApp } from '../store/app'
import { Row } from './AppearanceSettings'
import { Button, IconButton } from '@skribly/ui/actions'
import { Switch } from '@skribly/ui/forms'

type Option = Preferences['on'][number]

function OptionRow({
  option,
  title,
  text,
  preferences,
  onChange
}: {
  option: Option
  title: string
  text: string
  preferences: Preferences
  onChange: (next: Preferences) => void
}) {
  const id = useId()
  return (
    <Switch
      className="setting setting-toggle"
      data-a11y-option={option}
      labelPosition="start"
      isSelected={preferences.on.includes(option)}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onChange={() => onChange(toggleOption(preferences, option))}
    >
      <span className="text">
        <strong id={`${id}-title`}>{title}</strong>
        <span id={`${id}-text`}>{text}</span>
      </span>
    </Switch>
  )
}

export function AccessibilitySettings({ settings }: { settings: Settings }) {
  const { saveSettings } = useApp()
  const preferences = settings.accessibility
  const save = (accessibility: Preferences) => void attempt(() => saveSettings({ accessibility }))
  const smallest = preferences.size === TEXT_SIZES[0]
  const largest = preferences.size === TEXT_SIZES[TEXT_SIZES.length - 1]
  const row = { preferences, onChange: save }
  return (
    <>
      <div className="view-head">
        <div className="titles">
          <h1>Dostępność</h1>
          <p>
            Te same przełączniki co w panelu dostępności stron Skribly. Zapisują się na tym urządzeniu razem z
            pozostałymi ustawieniami aplikacji.
          </p>
        </div>
      </div>
      <div className="card" style={{ padding: '4px 16px', marginBottom: 14 }} data-tour="a11y-switches">
        <Row
          title="Rozmiar tekstu"
          text="Powiększa cały interfejs razem z terminalami i edytorem. Terminale dopasowują liczbę kolumn i wierszy do nowego rozmiaru, a strony w przeglądarce Skribly zachowują swój."
        >
          <div className="row" style={{ gap: 6 }} role="group" aria-label="Rozmiar tekstu">
            <IconButton
              label="Mniejszy tekst"
              variant="outline"
              className="target-44"
              onPress={() => save(stepSize(preferences, -1))}
              aria-disabled={smallest}
            >
              <Minus />
            </IconButton>
            <output style={{ minWidth: 52, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
              {preferences.size}%
            </output>
            <IconButton
              label="Większy tekst"
              variant="outline"
              className="target-44"
              onPress={() => save(stepSize(preferences, 1))}
              aria-disabled={largest}
            >
              <Plus />
            </IconButton>
          </div>
        </Row>
      </div>
      <div
        className="card"
        style={{ padding: '4px 16px', marginBottom: 14 }}
        role="group"
        aria-labelledby="a11y-display"
      >
        <h2 className="menu-label" id="a11y-display">
          Wyświetlanie
        </h2>
        <OptionRow
          option="grayscale"
          title="Skala szarości"
          text="Cały interfejs w odcieniach szarości. Włączenie wyłącza pozostałe tryby kolorów."
          {...row}
        />
        <OptionRow
          option="contrast"
          title="Wysoki kontrast"
          text="Motyw wysokiego kontrastu: czarne tło, biały tekst i żółty akcent, niezależnie od wybranego motywu."
          {...row}
        />
        <OptionRow
          option="invert"
          title="Odwrócone kolory"
          text="Odwraca jasność kolorów interfejsu. Obrazy zachowują swoje kolory."
          {...row}
        />
        <OptionRow
          option="light"
          title="Jasne tło"
          text="Jasny motyw Skribly, niezależnie od wybranego motywu."
          {...row}
        />
      </div>
      <div
        className="card"
        style={{ padding: '4px 16px', marginBottom: 14 }}
        role="group"
        aria-labelledby="a11y-reading"
      >
        <h2 className="menu-label" id="a11y-reading">
          Czytanie
        </h2>
        <OptionRow option="links" title="Podkreśl linki" text="Linki wyróżniają się nie tylko kolorem." {...row} />
        <OptionRow
          option="font"
          title="Czytelna czcionka"
          text="Verdana z większymi odstępami między literami. Kod i terminale zachowują czcionkę o stałej szerokości."
          {...row}
        />
        <OptionRow
          option="motion"
          title="Zatrzymaj animacje"
          text="Zatrzymuje przejścia i animacje. Jeśli system prosi o ograniczenie ruchu, animacje są zatrzymane także bez tego przełącznika."
          {...row}
        />
        <OptionRow
          option="focus"
          title="Wyraźny fokus"
          text="Gruba obwódka wokół elementu wybranego klawiaturą."
          {...row}
        />
      </div>
      <div className="card" style={{ padding: '4px 16px' }}>
        <Row
          title="Ustawienia domyślne"
          text="Przywraca rozmiar tekstu 100% i wyłącza wszystkie przełączniki z tej sekcji."
        >
          <Button
            variant="outline"
            className="target-44"
            onPress={() =>
              void attempt(
                () => saveSettings({ accessibility: DEFAULT_ACCESSIBILITY }),
                'Przywrócono domyślne ustawienia dostępności.'
              )
            }
          >
            <RotateCcw /> Przywróć ustawienia
          </Button>
        </Row>
      </div>
    </>
  )
}
