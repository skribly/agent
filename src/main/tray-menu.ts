/*
 * The menu of the icon in the macOS menu bar (the system tray on Windows and Linux), as one pure function.
 *
 * trayMenuTemplate() takes the state of the app (agent counts, the attention inbox, open and recent projects, the two
 * mirrored switches, today's usage and its estimated cost when cost is on for the tray) and the handlers, and returns an Electron menu template. It imports no Electron
 * runtime and reads nothing itself, so every state is tested without a window. Order of the items: a line with the
 * state of the agents, the inbox (at most five, newest first), open projects, recent projects, the two switches,
 * today's usage when there is a number, then Show Skribly, Settings, Check for updates (only when the platform has that
 * action) and Quit. A section with nothing to show is left out together with its separator. Names are cut to a fixed
 * length with an ellipsis so one long session or folder name cannot widen the menu.
 */
import type { MenuItemConstructorOptions } from 'electron'
import type { Translate } from './menus'

export const MENU_ITEMS_MAX = 5
export const LABEL_MAX = 36

export type TrayReason = 'blocked' | 'failed' | 'done'

export interface TrayInboxItem {
  id: string
  title: string
  reason: TrayReason
  since: number
}

export interface TrayProject {
  id: string
  name: string
}

export interface TrayMenuState {
  counts: { working: number; waiting: number; done: number }
  inbox: TrayInboxItem[]
  openProjects: TrayProject[]
  recentProjects: TrayProject[]
  quietNotifications: boolean
  networkOff: boolean
  usageToday?: number
  costToday?: string
  canCheckUpdates: boolean
}

export interface TrayMenuActions {
  show: () => void
  openInboxItem: (id: string) => void
  openProject: (id: string) => void
  setQuietNotifications: (on: boolean) => void
  setNetworkOff: (on: boolean) => void
  openSettings: () => void
  checkUpdates: () => void
}

export function cut(text: string, max = LABEL_MAX): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  const chars = [...clean]
  return chars.length > max
    ? `${chars
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`
    : clean
}

export function formatTokens(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(count >= 10_000_000 ? 0 : 1)} M`
  if (count >= 1_000) return `${(count / 1_000).toFixed(count >= 10_000 ? 0 : 1)} k`
  return String(Math.round(count))
}

const heading = (label: string): MenuItemConstructorOptions => ({ label, enabled: false })
const separator: MenuItemConstructorOptions = { type: 'separator' }

export function trayMenuTemplate(
  mt: Translate,
  state: TrayMenuState,
  actions: TrayMenuActions
): MenuItemConstructorOptions[] {
  const { working, waiting, done } = state.counts
  const out: MenuItemConstructorOptions[] = [
    heading(mt('Pracuje: {0} · Czeka: {1} · Gotowe: {2}', working, waiting, done))
  ]

  const inbox = [...state.inbox]
    .toSorted((a, b) => b.since - a.since || a.id.localeCompare(b.id))
    .slice(0, MENU_ITEMS_MAX)
  if (inbox.length) {
    const reasonLabel = (reason: TrayReason, title: string): string =>
      reason === 'blocked'
        ? mt('Czeka · {0}', title)
        : reason === 'failed'
          ? mt('Błąd · {0}', title)
          : mt('Gotowe · {0}', title)
    out.push(
      separator,
      heading(mt('Skrzynka uwagi')),
      ...inbox.map((item) => ({
        label: reasonLabel(item.reason, cut(item.title)),
        click: () => actions.openInboxItem(item.id)
      }))
    )
  }

  const projectItems = (list: TrayProject[]): MenuItemConstructorOptions[] =>
    list.slice(0, MENU_ITEMS_MAX).map((p) => ({ label: cut(p.name), click: () => actions.openProject(p.id) }))
  if (state.openProjects.length)
    out.push(separator, heading(mt('Otwarte projekty')), ...projectItems(state.openProjects))
  if (state.recentProjects.length)
    out.push(separator, heading(mt('Ostatnie projekty')), ...projectItems(state.recentProjects))

  out.push(
    separator,
    {
      label: mt('Ciche powiadomienia (bez dźwięku)'),
      type: 'checkbox',
      checked: state.quietNotifications,
      click: (item) => actions.setQuietNotifications(item.checked)
    },
    {
      label: mt('Bez połączeń sieciowych aplikacji'),
      type: 'checkbox',
      checked: state.networkOff,
      click: (item) => actions.setNetworkOff(item.checked)
    }
  )

  if (state.usageToday !== undefined && state.usageToday > 0)
    out.push(
      separator,
      heading(
        state.costToday
          ? mt('Dziś zużyto tokenów: {0} · szacunkowo {1}', formatTokens(state.usageToday), state.costToday)
          : mt('Dziś zużyto tokenów: {0}', formatTokens(state.usageToday))
      )
    )

  out.push(
    separator,
    { label: mt('Pokaż Skribly'), click: actions.show },
    { label: mt('Ustawienia'), click: actions.openSettings }
  )
  if (state.canCheckUpdates) out.push({ label: mt('Sprawdź aktualizacje'), click: actions.checkUpdates })
  out.push(separator, { label: mt('Zakończ'), role: 'quit' })
  return out
}
