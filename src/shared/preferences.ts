/*
 * The person's choices about how the Agent looks and behaves that used to be fixed in the code: the accent colour,
 * density and font of the interface, the sidebar, the panel layout, which agent events notify, the keyboard shortcuts,
 * a default model per agent, date and number formats, the tray and the view shown at start.
 *
 * Each choice is a top-level key of Settings with a default here, so it is saved in settings.json, travels with the
 * settings section of an exported archive and is reset by writing its default back (resetPatch). A stored value the
 * app does not know falls back to its default, field by field. The helpers that turn a choice into behaviour are pure
 * so both processes and the tests share them: the shortcut matcher, the date and number formats, the panel limit, the
 * start view, the tray rule and the model picked for a new session. .docs/reference/settings.md lists every key.
 * A chord needs mod or ctrl (or is an F key), never takes the edit and window keys of RESERVED_SHORTCUTS and belongs
 * to one action; stored chords that clash all fall back to their defaults. The sidebar key is one character. The
 * agent panel width an older version kept in the renderer's localStorage moves once into panels.dockWidth, unless the
 * setting was already changed.
 */

import { SEARCH_ENGINES, type SearchEngine } from './browser-search'

export const ACCENTS = ['theme', 'blue', 'green', 'violet', 'teal', 'magenta'] as const
export type Accent = (typeof ACCENTS)[number]
export const DENSITIES = ['compact', 'comfortable'] as const
export type Density = (typeof DENSITIES)[number]
export const UI_FONTS = ['kit', 'system'] as const
export type UiFont = (typeof UI_FONTS)[number]
export const SIDEBAR_WIDTHS = ['narrow', 'normal', 'wide'] as const
export type SidebarWidth = (typeof SIDEBAR_WIDTHS)[number]
export const CHAT_OPENS = ['end', 'last-message'] as const
export const CHAT_WIDTHS = ['standard', 'wide', 'full'] as const
export type ChatWidth = (typeof CHAT_WIDTHS)[number]
export type ChatOpens = (typeof CHAT_OPENS)[number]
export const DATE_ORDERS = ['auto', 'dmy', 'mdy', 'iso'] as const
export type DateOrder = (typeof DATE_ORDERS)[number]
export const TIME_CYCLES = ['auto', 'h23', 'h12'] as const
export type TimeCycle = (typeof TIME_CYCLES)[number]
export const NUMBER_STYLES = ['auto', 'space', 'comma', 'dot', 'apostrophe'] as const
export type NumberStyle = (typeof NUMBER_STYLES)[number]
export const DOCK_STARTS = ['last', 'open', 'closed'] as const
export type DockStart = (typeof DOCK_STARTS)[number]

export interface SidebarPrefs {
  docked: boolean
  labels: boolean
  width: SidebarWidth
  hidden: string[]
}

export interface PanelPrefs {
  perTab: number
  split: 'row' | 'col'
  dockAtStart: DockStart
  dockWidth: number
}

export interface ShortcutPrefs {
  palette: string
  dock: string
  inbox: string
  sidebar: string
  viewDigits: boolean
}

export interface FormatPrefs {
  date: DateOrder
  time: TimeCycle
  number: NumberStyle
}

export interface TrayPrefs {
  show: boolean
  closeToTray: boolean
}

export interface NotifyEvents {
  blocked: boolean
  done: boolean
  toasts: boolean
}

export interface Preferences {
  accent: Accent
  density: Density
  uiFont: UiFont
  sidebar: SidebarPrefs
  panels: PanelPrefs
  notifyEvents: NotifyEvents
  shortcuts: ShortcutPrefs
  defaultModels: Record<string, string>
  formats: FormatPrefs
  tray: TrayPrefs
  startupView: string
  searchEngine: SearchEngine
  chatOpensAt: ChatOpens
  chatWidth: ChatWidth
}

export type PreferenceKey = keyof Preferences

export const PANELS_PER_TAB = { min: 1, max: 6 }
export const DOCK_WIDTH = { min: 320, max: 760, step: 40 }
export const LEGACY_DOCK_WIDTH_KEY = 'skribly.dock.width'

export const DEFAULT_PREFERENCES: Preferences = {
  accent: 'theme',
  density: 'compact',
  uiFont: 'kit',
  sidebar: { docked: false, labels: true, width: 'normal', hidden: [] },
  panels: { perTab: 3, split: 'row', dockAtStart: 'last', dockWidth: 400 },
  notifyEvents: { blocked: true, done: true, toasts: true },
  shortcuts: { palette: 'mod+k', dock: 'mod+shift+a', inbox: 'mod+shift+u', sidebar: '[', viewDigits: true },
  defaultModels: {},
  formats: { date: 'auto', time: 'auto', number: 'auto' },
  tray: { show: true, closeToTray: false },
  startupView: 'home',
  searchEngine: 'duckduckgo',
  chatOpensAt: 'end',
  chatWidth: 'standard'
}

export const PREFERENCE_KEYS = Object.keys(DEFAULT_PREFERENCES) as PreferenceKey[]

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  list.includes(value as T) ? (value as T) : fallback

const bool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback)

const within = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback

export function legacyDockWidth(raw: string | null, current: number): number | undefined {
  if (raw === null || !raw.trim() || current !== DEFAULT_PREFERENCES.panels.dockWidth) return undefined
  const width = within(Number(raw), DOCK_WIDTH.min, DOCK_WIDTH.max, Number.NaN)
  return Number.isNaN(width) || width === current ? undefined : width
}

export const PINNED_VIEWS = ['home', 'settings'] as const

export function hiddenViews(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const v of value) {
    if (typeof v !== 'string' || !/^[a-z]{2,20}$/.test(v)) continue
    if ((PINNED_VIEWS as readonly string[]).includes(v) || out.includes(v)) continue
    out.push(v)
  }
  return out.slice(0, 40)
}

const MODIFIERS = ['mod', 'ctrl', 'alt', 'shift'] as const
type Modifier = (typeof MODIFIERS)[number]

export interface Chord {
  mods: Set<Modifier>
  key: string
}

export function parseShortcut(spec: unknown): Chord | undefined {
  if (typeof spec !== 'string') return undefined
  const text = spec.trim().toLowerCase()
  if (!text || text.length > 40) return undefined
  const parts = text.split(/\+(?!$)/).map((p) => p.trim())
  const key = parts.pop() ?? ''
  if (!key || MODIFIERS.includes(key as Modifier) || !/^([a-z0-9]|[[\]\\/;',.`=-]|f([1-9]|1[0-2]))$/.test(key))
    return undefined
  const mods = new Set<Modifier>()
  for (const part of parts) {
    if (!MODIFIERS.includes(part as Modifier) || mods.has(part as Modifier)) return undefined
    mods.add(part as Modifier)
  }
  return { mods, key }
}

export const RESERVED_SHORTCUTS = [
  ...['a', 'c', 'v', 'x', 'z', 'y', 'w', 'q', 'shift+z', 'shift+p'].map((k) => `mod+${k}`),
  ...Array.from({ length: 9 }, (_, i) => `mod+${i + 1}`)
]

export function normalizeShortcut(spec: unknown, fallback: string, bare = false): string {
  const chord = parseShortcut(spec)
  if (!chord) return fallback
  const fkey = /^f\d/.test(chord.key)
  if (bare) return chord.mods.size === 0 && !fkey ? chord.key : fallback
  if (!fkey && !chord.mods.has('mod') && !chord.mods.has('ctrl')) return fallback
  const text = [...MODIFIERS.filter((m) => chord.mods.has(m)), chord.key].join('+')
  return RESERVED_SHORTCUTS.includes(text) ? fallback : text
}

export type ChordAction = Exclude<keyof ShortcutPrefs, 'viewDigits' | 'sidebar'>
export const CHORD_ACTIONS: ChordAction[] = ['palette', 'dock', 'inbox']

export const shortcutTaken = (shortcuts: ShortcutPrefs, action: ChordAction, chord: string): boolean =>
  CHORD_ACTIONS.some((other) => other !== action && shortcuts[other] === chord)

export interface KeyLike {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

export function matchesShortcut(event: KeyLike, spec: string, mac: boolean): boolean {
  const chord = parseShortcut(spec)
  if (!chord) return false
  const wantMod = chord.mods.has('mod')
  const wantCtrl = chord.mods.has('ctrl')
  if (wantCtrl) {
    if (!event.ctrlKey) return false
    if (event.metaKey !== (mac && wantMod)) return false
  } else if (wantMod !== (event.metaKey || event.ctrlKey)) return false
  if (chord.mods.has('alt') !== event.altKey) return false
  if (chord.mods.has('shift') !== event.shiftKey) return false
  return event.key.toLowerCase() === chord.key
}

const models = (value: unknown): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const [agent, model] of Object.entries(record(value)))
    if (/^[a-z][\w:-]{0,40}$/.test(agent) && typeof model === 'string' && validModelName(model.trim()))
      out[agent] = model.trim()
  return out
}

export const validModelName = (name: string): boolean => /^[A-Za-z0-9][\w.:/@[\]-]{0,79}$/.test(name)

function shortcutPrefs(keys: Record<string, unknown>): ShortcutPrefs {
  const d = DEFAULT_PREFERENCES.shortcuts
  const chords = Object.fromEntries(CHORD_ACTIONS.map((a) => [a, normalizeShortcut(keys[a], d[a])])) as Record<
    ChordAction,
    string
  >
  const distinct = new Set(Object.values(chords)).size === CHORD_ACTIONS.length
  return {
    ...(distinct ? chords : { palette: d.palette, dock: d.dock, inbox: d.inbox }),
    sidebar: normalizeShortcut(keys.sidebar, d.sidebar, true),
    viewDigits: bool(keys.viewDigits, d.viewDigits)
  }
}

export function normalizePreferences(value: unknown): Preferences {
  const raw = record(value)
  const d = DEFAULT_PREFERENCES
  const sidebar = record(raw.sidebar)
  const panels = record(raw.panels)
  const events = record(raw.notifyEvents)
  const keys = record(raw.shortcuts)
  const formats = record(raw.formats)
  const tray = record(raw.tray)
  return {
    accent: oneOf(ACCENTS, raw.accent, d.accent),
    density: oneOf(DENSITIES, raw.density, d.density),
    uiFont: oneOf(UI_FONTS, raw.uiFont, d.uiFont),
    sidebar: {
      docked: bool(sidebar.docked, d.sidebar.docked),
      labels: bool(sidebar.labels, d.sidebar.labels),
      width: oneOf(SIDEBAR_WIDTHS, sidebar.width, d.sidebar.width),
      hidden: hiddenViews(sidebar.hidden)
    },
    panels: {
      perTab: within(panels.perTab, PANELS_PER_TAB.min, PANELS_PER_TAB.max, d.panels.perTab),
      split: panels.split === 'col' ? 'col' : 'row',
      dockAtStart: oneOf(DOCK_STARTS, panels.dockAtStart, d.panels.dockAtStart),
      dockWidth: within(panels.dockWidth, DOCK_WIDTH.min, DOCK_WIDTH.max, d.panels.dockWidth)
    },
    notifyEvents: {
      blocked: bool(events.blocked, d.notifyEvents.blocked),
      done: bool(events.done, d.notifyEvents.done),
      toasts: bool(events.toasts, d.notifyEvents.toasts)
    },
    shortcuts: shortcutPrefs(keys),
    defaultModels: models(raw.defaultModels),
    formats: {
      date: oneOf(DATE_ORDERS, formats.date, d.formats.date),
      time: oneOf(TIME_CYCLES, formats.time, d.formats.time),
      number: oneOf(NUMBER_STYLES, formats.number, d.formats.number)
    },
    tray: { show: bool(tray.show, d.tray.show), closeToTray: bool(tray.closeToTray, d.tray.closeToTray) },
    startupView:
      typeof raw.startupView === 'string' && /^[a-z]{2,20}$/.test(raw.startupView) ? raw.startupView : 'home',
    searchEngine: oneOf(SEARCH_ENGINES, raw.searchEngine, d.searchEngine),
    chatOpensAt: oneOf(CHAT_OPENS, raw.chatOpensAt, d.chatOpensAt),
    chatWidth: oneOf(CHAT_WIDTHS, raw.chatWidth, d.chatWidth)
  }
}

export function resetPatch<K extends PreferenceKey>(
  current: Preferences,
  key: K,
  field?: keyof Preferences[K]
): Partial<Preferences> {
  const fallback = structuredClone(DEFAULT_PREFERENCES[key])
  if (field === undefined || typeof fallback !== 'object' || fallback === null) return { [key]: fallback }
  const value = {
    ...(current[key] as object),
    [field]: (fallback as Record<PropertyKey, unknown>)[field as PropertyKey]
  }
  return { [key]: value } as Partial<Preferences>
}

export function isDefault<K extends PreferenceKey>(
  current: Preferences,
  key: K,
  field?: keyof Preferences[K]
): boolean {
  const fallback = DEFAULT_PREFERENCES[key]
  const pick = (v: unknown) => (field === undefined ? v : (v as Record<PropertyKey, unknown>)[field as PropertyKey])
  return JSON.stringify(pick(current[key])) === JSON.stringify(pick(fallback))
}

export const tabIsFull = (panes: number, perTab: number): boolean => panes >= perTab

export function startView(pref: string, last: string | null, known: (id: string) => boolean): string {
  if (pref === 'last') return last && known(last) && last !== 'settings' ? last : 'home'
  return known(pref) ? pref : 'home'
}

export const keepsRunning = (platform: string, tray: TrayPrefs): boolean =>
  platform === 'darwin' || (tray.show && tray.closeToTray)

export function modelFor(
  agent: string,
  requested: string | undefined,
  resuming: boolean,
  defaults: Record<string, string> | undefined
): string | undefined {
  if (requested) return requested
  if (resuming) return undefined
  const model = defaults?.[agent]
  return model && validModelName(model) ? model : undefined
}

export const notifiesOn = (status: 'blocked' | 'done' | 'message' | 'retry', events: NotifyEvents): boolean =>
  events[status === 'done' ? 'done' : 'blocked']

const NUMBER_LOCALES: Record<Exclude<NumberStyle, 'auto'>, string> = {
  space: 'pl-PL',
  comma: 'en-US',
  dot: 'de-DE',
  apostrophe: 'de-CH'
}

export const numberLocale = (style: NumberStyle, locale: string): string =>
  style === 'auto' ? locale : NUMBER_LOCALES[style]

export const timeOptions = (cycle: TimeCycle): Intl.DateTimeFormatOptions =>
  cycle === 'auto' ? {} : { hourCycle: cycle }

const pad = (n: number): string => String(n).padStart(2, '0')

export function numericDate(date: Date, order: DateOrder, locale: string): string {
  const d = pad(date.getDate())
  const m = pad(date.getMonth() + 1)
  const y = String(date.getFullYear())
  if (order === 'dmy') return `${d}.${m}.${y}`
  if (order === 'mdy') return `${m}/${d}/${y}`
  if (order === 'iso') return `${y}-${m}-${d}`
  return date.toLocaleDateString(locale)
}

export function numericDayMonth(date: Date, order: DateOrder): string | undefined {
  const d = pad(date.getDate())
  const m = pad(date.getMonth() + 1)
  if (order === 'dmy') return `${d}.${m}`
  if (order === 'mdy') return `${m}/${d}`
  if (order === 'iso') return `${m}-${d}`
  return undefined
}

export const SIDEBAR_REM: Record<SidebarWidth, number> = { narrow: 13, normal: 15, wide: 18 }

export const accentShown = (accent: Accent, theme: string): Accent => (theme === 'contrast' ? 'theme' : accent)
