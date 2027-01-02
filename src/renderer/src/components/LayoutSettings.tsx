/*
 * Settings → Układ i skróty: the view shown at start, the sidebar (pinned at start, labels, panel width), the panels of
 * a tab (how many, where a new one stands), the agent panel (open at start, width) and the keyboard shortcuts. Every
 * row saves at once and has a reset to the default of src/shared/preferences.ts. A shortcut is written as text
 * ("mod+shift+a"; mod is Command on macOS and Ctrl elsewhere) and saved when the field loses focus, only if it parses,
 * holds mod or ctrl, is not an edit or window key and no other action has it; the sidebar key is one character without
 * a modifier, as the kit's rail expects.
 */
import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import {
  DOCK_WIDTH,
  normalizeShortcut,
  PINNED_VIEWS,
  PANELS_PER_TAB,
  shortcutTaken,
  type Preferences,
  type ShortcutPrefs
} from '@shared/preferences'
import type { Settings } from '@shared/types'
import { IconButton } from '@skribly/ui/actions'
import { Input } from '@skribly/ui/forms'
import { Segmented } from '@skribly/ui/navigation'
import { formatShortcut } from '../lib/shortcuts'
import { NAV, NAV_BOTTOM } from '../nav'
import { attempt, useApp } from '../store/app'
import { tr } from '../i18n/current'
import { Switch } from './ui'
import { PrefRow, PrefSelect } from './PrefRow'
import { SettingsTabs } from './SettingsTabs'

function Stepper({
  value,
  unit,
  less,
  more,
  min,
  max,
  step,
  onChange
}: {
  value: number
  unit?: string
  less: string
  more: string
  min: number
  max: number
  step: number
  onChange: (value: number) => void
}) {
  return (
    <div className="row" style={{ gap: 6 }}>
      <IconButton
        label={less}
        variant="outline"
        size="sm"
        isDisabled={value <= min}
        onPress={() => onChange(value - step)}
      >
        <Minus />
      </IconButton>
      <span style={{ minWidth: 52, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
        {value}
        {unit ? ` ${unit}` : ''}
      </span>
      <IconButton
        label={more}
        variant="outline"
        size="sm"
        isDisabled={value >= max}
        onPress={() => onChange(value + step)}
      >
        <Plus />
      </IconButton>
    </div>
  )
}

function ShortcutField({
  id,
  title,
  settings,
  save
}: {
  id: Exclude<keyof ShortcutPrefs, 'viewDigits'>
  title: string
  settings: Settings
  save: (patch: Partial<Preferences>) => void
}) {
  const saved = settings.shortcuts[id]
  const [draft, setDraft] = useState<{ base: string; text: string }>({ base: saved, text: saved })
  const text = draft.base === saved ? draft.text : saved
  const bare = id === 'sidebar'
  const commit = () => {
    const next = normalizeShortcut(text, '', bare)
    if (!next) {
      useApp.getState().toast('error', 'Nieprawidłowy skrót.')
      setDraft({ base: saved, text: saved })
      return
    }
    if (id !== 'sidebar' && shortcutTaken(settings.shortcuts, id, next)) {
      useApp.getState().toast('error', 'Ten skrót należy już do innej akcji.')
      setDraft({ base: saved, text: saved })
      return
    }
    setDraft({ base: next, text: next })
    if (next !== saved) save({ shortcuts: { ...settings.shortcuts, [id]: next } })
  }
  return (
    <PrefRow title={title} text={formatShortcut(saved)} setting="shortcuts" field={id}>
      <Input
        aria-label={title}
        value={text}
        spellCheck={false}
        style={{ width: 150 }}
        onChange={(e) => setDraft({ base: saved, text: e.target.value })}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </PrefRow>
  )
}

export function LayoutSettings({ settings }: { settings: Settings }) {
  const saveSettings = useApp((s) => s.saveSettings)
  const save = (patch: Partial<Preferences>) => void attempt(() => saveSettings(patch))
  const { sidebar, panels, shortcuts } = settings
  return (
    <>
      <div className="view-head">
        <div className="titles">
          <h1>Układ i skróty</h1>
          <p>Widok na start, pasek boczny, panele i skróty klawiszowe.</p>
        </div>
      </div>
      <SettingsTabs
        section="layout"
        label="Układ i skróty"
        panels={{
          sidebar: (
            <div className="card" style={{ padding: '4px 16px' }}>
              <PrefSelect
                label="Widok na start"
                text="Co pokazuje aplikacja po uruchomieniu."
                setting="startupView"
                value={settings.startupView}
                items={[
                  { id: 'last', label: tr('Ostatnio otwarty widok') },
                  ...NAV.map((n) => ({ id: n.id as string, label: tr(n.label) }))
                ]}
                onChange={(startupView) => save({ startupView })}
              />
              <PrefRow
                title="Panel boczny przypięty na start"
                text="Panel sekcji stoi obok treści, zamiast otwierać się nad nią."
                setting="sidebar"
                field="docked"
              >
                <Switch
                  on={sidebar.docked}
                  onChange={(docked) => save({ sidebar: { ...sidebar, docked } })}
                  label="Panel boczny przypięty na start"
                />
              </PrefRow>
              <PrefRow title="Podpisy pod ikonami paska" setting="sidebar" field="labels">
                <Switch
                  on={sidebar.labels}
                  onChange={(labels) => save({ sidebar: { ...sidebar, labels } })}
                  label="Podpisy pod ikonami paska"
                />
              </PrefRow>
              <PrefRow title="Szerokość panelu bocznego" setting="sidebar" field="width">
                <Segmented
                  label="Szerokość panelu bocznego"
                  size="sm"
                  value={sidebar.width}
                  onChange={(width) => save({ sidebar: { ...sidebar, width } })}
                  options={[
                    { value: 'narrow', label: 'Wąski' },
                    { value: 'normal', label: 'Zwykły' },
                    { value: 'wide', label: 'Szeroki' }
                  ]}
                />
              </PrefRow>
              <PrefRow
                title="Widoki w pasku bocznym"
                text="Widok, którego nie używasz, możesz schować z paska bocznego. Nadal otworzysz go z palety poleceń i skrótem. Pulpit i Ustawienia zostają zawsze."
                setting="sidebar"
                field="hidden"
              >
                <div className="hidden-views">
                  {[...NAV, ...NAV_BOTTOM]
                    .filter((n) => !(PINNED_VIEWS as readonly string[]).includes(n.id))
                    .map((n) => {
                      const shown = !sidebar.hidden.includes(n.id)
                      return (
                        <label key={n.id} className="hidden-view">
                          <Switch
                            on={shown}
                            label={tr(n.label)}
                            onChange={(on) =>
                              save({
                                sidebar: {
                                  ...sidebar,
                                  hidden: on ? sidebar.hidden.filter((id) => id !== n.id) : [...sidebar.hidden, n.id]
                                }
                              })
                            }
                          />
                          <span>{tr(n.label)}</span>
                        </label>
                      )
                    })}
                </div>
              </PrefRow>
            </div>
          ),
          panels: (
            <div className="card" style={{ padding: '4px 16px' }}>
              <PrefRow
                title="Panele w jednej karcie"
                text="Ile paneli agentów i terminali mieści karta, zanim następny otworzy się w nowej."
                setting="panels"
                field="perTab"
              >
                <Stepper
                  value={panels.perTab}
                  less="Mniej paneli"
                  more="Więcej paneli"
                  min={PANELS_PER_TAB.min}
                  max={PANELS_PER_TAB.max}
                  step={1}
                  onChange={(perTab) => save({ panels: { ...panels, perTab } })}
                />
              </PrefRow>
              <PrefRow title="Nowy panel staje" setting="panels" field="split">
                <Segmented
                  label="Nowy panel staje"
                  size="sm"
                  value={panels.split}
                  onChange={(split) => save({ panels: { ...panels, split } })}
                  options={[
                    { value: 'row', label: 'Obok' },
                    { value: 'col', label: 'Pod spodem' }
                  ]}
                />
              </PrefRow>
              <PrefRow title="Panel agenta na start" setting="panels" field="dockAtStart">
                <Segmented
                  label="Panel agenta na start"
                  size="sm"
                  value={panels.dockAtStart}
                  onChange={(dockAtStart) => save({ panels: { ...panels, dockAtStart } })}
                  options={[
                    { value: 'last', label: 'Jak ostatnio' },
                    { value: 'open', label: 'Otwarty' },
                    { value: 'closed', label: 'Zamknięty' }
                  ]}
                />
              </PrefRow>
              <PrefRow
                title="Szerokość panelu agenta"
                text="Zmienia się też przeciąganiem krawędzi panelu."
                setting="panels"
                field="dockWidth"
              >
                <Stepper
                  value={panels.dockWidth}
                  unit="px"
                  less="Węższy panel"
                  more="Szerszy panel"
                  min={DOCK_WIDTH.min}
                  max={DOCK_WIDTH.max}
                  step={DOCK_WIDTH.step}
                  onChange={(dockWidth) =>
                    save({
                      panels: {
                        ...panels,
                        dockWidth: Math.min(DOCK_WIDTH.max, Math.max(DOCK_WIDTH.min, dockWidth))
                      }
                    })
                  }
                />
              </PrefRow>
              <PrefRow
                title="Czat otwiera się"
                text="Na Twojej ostatniej wiadomości długą odpowiedź czytasz od początku."
                setting="chatOpensAt"
              >
                <Segmented
                  label="Czat otwiera się"
                  size="sm"
                  value={settings.chatOpensAt}
                  onChange={(chatOpensAt) => save({ chatOpensAt })}
                  options={[
                    { value: 'end', label: 'Na końcu' },
                    { value: 'last-message', label: 'Na ostatniej wiadomości' }
                  ]}
                />
              </PrefRow>
              <PrefRow
                title="Szerokość czatu"
                text="Na szerokim panelu wiadomości mogą zajmować więcej miejsca niż dzisiejsze 88% szerokości."
                setting="chatWidth"
              >
                <Segmented
                  label="Szerokość czatu"
                  size="sm"
                  value={settings.chatWidth}
                  onChange={(chatWidth) => save({ chatWidth })}
                  options={[
                    { value: 'standard', label: 'Standardowa' },
                    { value: 'wide', label: 'Szeroka' },
                    { value: 'full', label: 'Pełna' }
                  ]}
                />
              </PrefRow>
            </div>
          ),
          shortcuts: (
            <>
              <h3 style={{ margin: '0 0 8px' }}>Skróty klawiszowe</h3>
              <p className="small muted" style={{ marginBottom: 8 }}>
                mod to Command na macOS i Ctrl w innych systemach, na przykład mod+shift+a. Skrót potrzebuje mod albo
                ctrl, a skróty schowka i okna (mod+c, mod+v, mod+w...) zostają zajęte. Pasek boczny: jeden klawisz bez
                modyfikatora.
              </p>
              <div className="card" style={{ padding: '4px 16px' }}>
                <ShortcutField id="palette" title="Paleta poleceń" settings={settings} save={save} />
                <ShortcutField id="dock" title="Panel agenta" settings={settings} save={save} />
                <ShortcutField id="inbox" title="Skrzynka uwagi" settings={settings} save={save} />
                <ShortcutField id="sidebar" title="Zwiń lub rozwiń pasek boczny" settings={settings} save={save} />
                <PrefRow
                  title="Widoki pod cyframi"
                  text="mod+1…9 otwiera widoki w kolejności paska."
                  setting="shortcuts"
                  field="viewDigits"
                >
                  <Switch
                    on={shortcuts.viewDigits}
                    onChange={(viewDigits) => save({ shortcuts: { ...shortcuts, viewDigits } })}
                    label="Widoki pod cyframi"
                  />
                </PrefRow>
              </div>
            </>
          )
        }}
      />
    </>
  )
}
