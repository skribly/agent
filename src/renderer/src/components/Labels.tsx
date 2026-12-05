/*
 * The labels of the open project in the look of the kit: a badge per label (a kit tone, or a custom colour that passed
 * the 3:1 check, filled with it and with black or white text, whichever contrasts more), a menu that puts labels on one
 * item (opened from a button or from the context menu of a task, a TODO item or a pipeline), the manager where a label
 * is created, renamed, recoloured and deleted, and the filter and group bar of a list. The data is the labels of the
 * project's configuration. The colour picker offers the kit tones as suggestions, the colours used last on this
 * computer (browser storage, at most eight, only colours that were saved) and the kit's ColorInput: a saturation and
 * brightness area with a hue slider and a hex field, with the contrast of the colour shown under it and a warning when it
 * is too weak. A recolour from the manager is saved once the colour stops changing, so dragging in the area does not
 * write the project on every move; a label row is keyed by its id and name, so a recolour keeps the picker open.
 */

import { Check, Tag } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  checkColour,
  cleanName,
  createLabel,
  deleteLabel,
  isHex,
  isTone,
  labelsOf,
  labelUsage,
  LABEL_TONES,
  MAX_LABEL_NAME,
  parseHex,
  textOn,
  toggleItemLabel,
  updateLabel,
  EMPTY_LABELS,
  type LabelDef,
  type LabelResult,
  type LabelTone,
  type ProjectLabels
} from '@shared/labels'
import { Button, IconButton } from '@skribly/ui/actions'
import { Badge } from '@skribly/ui/feedback'
import { ColorInput, Input } from '@skribly/ui/forms'
import { tokens } from '@skribly/ui/tokens'
import { tr } from '../i18n'
import { api } from '../lib/api'
import { attempt, currentProject, useApp } from '../store/app'
import { fitBox, type Box } from '../lib/fit'
import { Modal } from './ui'

const RECENT_KEY = 'skribly.labels.recentColours'
const MAX_RECENT = 8
const SAVE_DELAY = 400
const START_COLOUR = tokens.light.accent

const toneName = (tone: LabelTone): string =>
  ({
    neutral: tr('Szary'),
    accent: tr('Bursztynowy'),
    ok: tr('Zielony'),
    warn: tr('Pomarańczowy'),
    danger: tr('Czerwony'),
    info: tr('Niebieski')
  })[tone]

const ERROR_TEXT: Record<Extract<LabelResult, { ok: false }>['error'], string> = {
  name: 'Wpisz nazwę etykiety.',
  duplicate: 'Etykieta o takiej nazwie już jest.',
  colour: 'Ten kolor jest za blady w jednym z motywów (potrzeba kontrastu 3:1). Wybierz ciemniejszy lub jaśniejszy.',
  limit: 'Projekt ma już najwięcej etykiet, jakie można mieć.'
}

const saveProjectLabels = async (next: ProjectLabels) => {
  const current = currentProject()
  if (!current) return
  await attempt(async () => {
    await api.projectUpdate(current.id, { config: { labels: next } })
    await useApp.getState().refreshProjects()
  })
}

export function useProjectLabels(): {
  projectId?: string
  labels: ProjectLabels
  save: (next: ProjectLabels) => Promise<void>
} {
  const project = useApp((s) => s.projects.find((p) => p.id === s.projectId))
  const labels = project?.config.labels ?? EMPTY_LABELS
  return { projectId: project?.id, labels, save: saveProjectLabels }
}

export function LabelBadge({ def }: { def: LabelDef }) {
  if (isTone(def.color))
    return (
      <Badge tone={def.color} size="sm">
        {def.name}
      </Badge>
    )
  return (
    <Badge
      size="sm"
      className="label-custom-badge"
      style={{ background: def.color, borderColor: def.color, color: textOn(def.color) }}
    >
      {def.name}
    </Badge>
  )
}

export function ItemLabels({ labels, itemKey }: { labels: ProjectLabels; itemKey: string }) {
  const list = labelsOf(labels, itemKey)
  if (!list.length) return null
  return (
    <span className="label-row" data-testid="item-labels">
      {list.map((d) => (
        <LabelBadge key={d.id} def={d} />
      ))}
    </span>
  )
}

function LabelChoices({ itemKey, onManage }: { itemKey: string; onManage: () => void }) {
  const { labels, save } = useProjectLabels()
  const have = labels.items[itemKey] || []
  return (
    <div>
      {labels.defs.length === 0 && <p className="small muted label-menu-empty">Ten projekt nie ma jeszcze etykiet.</p>}
      {labels.defs.map((d) => (
        <button
          key={d.id}
          type="button"
          role="menuitemcheckbox"
          aria-checked={have.includes(d.id)}
          className="label-menu-item"
          onClick={() => void save(toggleItemLabel(labels, itemKey, d.id))}
        >
          <span className="label-menu-check" aria-hidden="true">
            {have.includes(d.id) && <Check size={14} />}
          </span>
          <LabelBadge def={d} />
        </button>
      ))}
      <button type="button" role="menuitem" className="label-menu-item label-menu-manage" onClick={onManage}>
        Zarządzaj etykietami…
      </button>
    </div>
  )
}

function Floating({
  x,
  y,
  onClose,
  children,
  label
}: {
  x: number
  y: number
  onClose: () => void
  children: ReactNode
  label: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<Box>({ left: x, top: y })
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    setAt(fitBox(x, y, el.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }))
  }, [x, y])
  useEffect(() => {
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', key)
    box.current?.querySelector<HTMLElement>('button')?.focus()
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', key)
    }
  }, [onClose])
  return (
    <div ref={box} role="menu" aria-label={label} className="label-menu" style={at}>
      {children}
    </div>
  )
}

export function useLabelMenu(): {
  menu: ReactNode
  openAt: (itemKey: string, x: number, y: number) => void
  onContextMenu: (itemKey: string) => (e: React.MouseEvent) => void
} {
  const [at, setAt] = useState<{ itemKey: string; x: number; y: number }>()
  const [managing, setManaging] = useState(false)
  const menu = (
    <>
      {at && (
        <Floating x={at.x} y={at.y} label="Etykiety pozycji" onClose={() => setAt(undefined)}>
          <LabelChoices
            itemKey={at.itemKey}
            onManage={() => {
              setAt(undefined)
              setManaging(true)
            }}
          />
        </Floating>
      )}
      {managing && <LabelManager onClose={() => setManaging(false)} />}
    </>
  )
  return {
    menu,
    openAt: (itemKey, x, y) => setAt({ itemKey, x, y }),
    onContextMenu: (itemKey) => (e) => {
      e.preventDefault()
      setAt({ itemKey, x: e.clientX, y: e.clientY })
    }
  }
}

export function LabelButton({
  itemKey,
  openAt,
  describedBy
}: {
  itemKey: string
  openAt: (itemKey: string, x: number, y: number) => void
  describedBy?: string
}) {
  return (
    <IconButton
      label="Etykiety"
      size="sm"
      aria-describedby={describedBy}
      onPress={() => {
        const active = document.activeElement?.getBoundingClientRect()
        openAt(itemKey, active?.left ?? 200, (active?.bottom ?? 200) + 4)
      }}
    >
      <Tag aria-hidden="true" />
    </IconButton>
  )
}

function Swatch({ color, active, onPick }: { color: LabelTone | string; active: boolean; onPick: () => void }) {
  const name = isTone(color) ? toneName(color) : color
  return (
    <button
      type="button"
      className="label-swatch"
      aria-label={name}
      aria-pressed={active}
      onClick={onPick}
      data-tone={isTone(color) ? color : undefined}
      style={isTone(color) ? undefined : { background: color, color: textOn(color) }}
    >
      {active && <Check size={12} aria-hidden="true" />}
    </button>
  )
}

function readRecent(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .map((c) => parseHex(String(c)))
      .filter((c): c is string => c !== undefined)
      .slice(0, MAX_RECENT)
  } catch {
    return []
  }
}

function rememberColour(color: string): boolean {
  const hex = parseHex(color)
  if (!hex) return false
  try {
    localStorage.setItem(
      RECENT_KEY,
      JSON.stringify([hex, ...readRecent().filter((c) => c !== hex)].slice(0, MAX_RECENT))
    )
    return true
  } catch {
    return false
  }
}

function ColourPicker({ value, onChange }: { value: LabelTone | string; onChange: (color: string) => void }) {
  const [draft, setDraft] = useState(isHex(value) ? value : START_COLOUR)
  const recent = readRecent()
  const check = checkColour(draft)
  const pick = (raw: string) => {
    const hex = parseHex(raw)
    if (!hex) return
    setDraft(hex)
    onChange(hex)
  }
  return (
    <div className="label-colours">
      <fieldset className="row wrap label-fieldset" style={{ gap: 6 }}>
        <legend className="sr-only">Kolor</legend>
        {LABEL_TONES.map((t) => (
          <Swatch key={t} color={t} active={value === t} onPick={() => onChange(t)} />
        ))}
      </fieldset>
      {recent.length > 0 && (
        <fieldset className="row wrap label-fieldset" style={{ gap: 6 }}>
          <legend className="tiny muted">Ostatnie kolory</legend>
          {recent.map((c) => (
            <Swatch key={c} color={c} active={value === c} onPick={() => pick(c)} />
          ))}
        </fieldset>
      )}
      <ColorInput
        className="label-colour-input"
        label={tr('Własny kolor (#rrggbb)')}
        value={draft}
        onChange={pick}
        pickerLabel={tr('Wybierz kolor')}
        areaLabel={tr('Nasycenie i jasność')}
        hueLabel={tr('Odcień')}
        swatches={recent}
        swatchesLabel={tr('Ostatnie kolory')}
        status={{
          tone: check.ok ? 'ok' : 'warn',
          message: check.ok
            ? `Kontrast ${check.lowest.toFixed(1)}:1 — dobry`
            : `Kontrast ${check.lowest.toFixed(1)}:1 — za mało, potrzeba 3:1`
        }}
      />
    </div>
  )
}

function LabelRow({ def, count }: { def: LabelDef; count: number }) {
  const { labels, save } = useProjectLabels()
  const [name, setName] = useState(def.name)
  const [error, setError] = useState('')
  const pending = useRef<string | undefined>(undefined)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const apply = async (patch: { name?: string; color?: string }) => {
    const result = updateLabel(labels, def.id, patch)
    if (!result.ok) {
      setError(ERROR_TEXT[result.error])
      return
    }
    setError('')
    if (patch.color && !isTone(patch.color)) rememberColour(patch.color)
    await save(result.labels)
  }
  const latest = useRef(apply)
  useLayoutEffect(() => {
    latest.current = apply
  })
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      if (pending.current) void latest.current({ color: pending.current })
    },
    []
  )
  const recolour = (color: string) => {
    clearTimeout(timer.current)
    pending.current = undefined
    if (isTone(color)) {
      void apply({ color })
      return
    }
    pending.current = color
    timer.current = setTimeout(() => {
      pending.current = undefined
      void latest.current({ color })
    }, SAVE_DELAY)
  }
  return (
    <li className="label-manage-row">
      <div className="row" style={{ gap: 8 }}>
        <LabelBadge def={def} />
        <Input
          aria-label={`Nazwa etykiety ${def.name}`}
          maxLength={MAX_LABEL_NAME}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name !== def.name && void apply({ name })}
          onKeyDown={(e) => e.key === 'Enter' && void apply({ name })}
        />
        <span className="tiny muted">{count}</span>
        <Button variant="outline" size="sm" onPress={() => void save(deleteLabel(labels, def.id))}>
          {`Usuń ${def.name}`}
        </Button>
      </div>
      <ColourPicker value={def.color} onChange={recolour} />
      {error && (
        <p className="small label-bad" role="alert">
          {error}
        </p>
      )}
    </li>
  )
}

export function LabelManager({ onClose }: { onClose: () => void }) {
  const { labels, save } = useProjectLabels()
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>('accent')
  const [error, setError] = useState('')
  const add = async () => {
    const result = createLabel(labels, name, color)
    if (!result.ok) {
      setError(ERROR_TEXT[result.error])
      return
    }
    setError('')
    setName('')
    if (!isTone(color)) rememberColour(color)
    await save(result.labels)
  }
  return (
    <Modal title="Etykiety projektu" wide onClose={onClose} footer={<Button onPress={onClose}>Gotowe</Button>}>
      <p className="small muted">
        Etykiety należą do tego projektu, zostają na tym komputerze i wchodzą do eksportu ustawień projektu.
      </p>
      <ul className="label-manage" aria-label="Etykiety">
        {labelUsage(labels).map((d) => (
          <LabelRow key={`${d.id}:${d.name}`} def={d} count={d.count} />
        ))}
      </ul>
      <div className="label-new">
        <label className="field">
          <span>Nowa etykieta</span>
          <Input
            aria-label="Nazwa nowej etykiety"
            maxLength={MAX_LABEL_NAME}
            placeholder="np. pilne"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void add()}
          />
        </label>
        <ColourPicker value={color} onChange={setColor} />
        <span className="row small muted" style={{ gap: 6 }} data-testid="label-preview">
          Podgląd <LabelBadge def={{ id: 'preview', name: cleanName(name) || 'Aa', color }} />
        </span>
        <Button onPress={() => void add()}>Dodaj etykietę</Button>
        {error && (
          <p className="small label-bad" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export function LabelFilterBar({
  labels,
  filter,
  onFilter,
  grouped,
  onGroup,
  onManage
}: {
  labels: ProjectLabels
  filter: string
  onFilter: (id: string) => void
  grouped: boolean
  onGroup: (on: boolean) => void
  onManage: () => void
}) {
  const usage = labelUsage(labels)
  return (
    <fieldset className="row wrap label-bar label-fieldset" style={{ gap: 4 }}>
      <legend className="sr-only">Filtr etykiet</legend>
      <span className="tiny muted">Etykieta:</span>
      <Button variant={filter ? 'outline' : 'primary'} size="sm" onPress={() => onFilter('')}>
        Wszystkie
      </Button>
      {usage.map((d) => (
        <Button
          key={d.id}
          variant={filter === d.id ? 'primary' : 'outline'}
          size="sm"
          aria-pressed={filter === d.id}
          onPress={() => onFilter(filter === d.id ? '' : d.id)}
        >
          {`${d.name} (${d.count})`}
        </Button>
      ))}
      <Button variant={filter === 'none' ? 'primary' : 'outline'} size="sm" onPress={() => onFilter('none')}>
        Bez etykiety
      </Button>
      <Button
        variant={grouped ? 'primary' : 'outline'}
        size="sm"
        aria-pressed={grouped}
        onPress={() => onGroup(!grouped)}
      >
        Grupuj według etykiet
      </Button>
      <Button variant="outline" size="sm" onPress={onManage}>
        Etykiety…
      </Button>
    </fieldset>
  )
}
