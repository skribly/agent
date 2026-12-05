/*
 * Tests of the tray menu template: every state of the app, long names, both languages and the two mirrored switches.
 */
import { describe, expect, it } from 'vitest'
import { must } from './helpers/must'
import en from '../src/renderer/src/i18n/en.json'
import { LABEL_MAX, MENU_ITEMS_MAX, cut, formatTokens, trayMenuTemplate } from '../src/main/tray-menu'
import type { TrayMenuActions, TrayMenuState } from '../src/main/tray-menu'
import { translateText } from '../src/main/ui-text'

const english = new Map(Object.entries(en as Record<string, string>))
const mtFor =
  (lang: string) =>
  (text: string, ...args: Array<string | number>) =>
    translateText(lang, (l) => (l === 'en' ? english : undefined), text, args)

const calls: string[] = []
const actions: TrayMenuActions = {
  show: () => calls.push('show'),
  openInboxItem: (id) => calls.push(`inbox:${id}`),
  openProject: (id) => calls.push(`project:${id}`),
  setQuietNotifications: (on) => calls.push(`quiet:${on}`),
  setNetworkOff: (on) => calls.push(`network:${on}`),
  openSettings: () => calls.push('settings'),
  checkUpdates: () => calls.push('updates')
}

const empty: TrayMenuState = {
  counts: { working: 0, waiting: 0, done: 0 },
  inbox: [],
  openProjects: [],
  recentProjects: [],
  quietNotifications: true,
  networkOff: false,
  canCheckUpdates: true
}

const labels = (state: TrayMenuState, lang = 'pl') =>
  trayMenuTemplate(mtFor(lang), state, actions).map((i) => (i.type === 'separator' ? '---' : i.label))

describe('trayMenuTemplate', () => {
  it('has the basics when there is no project and nothing waits', () => {
    expect(labels(empty)).toEqual([
      'Pracuje: 0 · Czeka: 0 · Gotowe: 0',
      '---',
      'Ciche powiadomienia (bez dźwięku)',
      'Bez połączeń sieciowych aplikacji',
      '---',
      'Pokaż Skribly',
      'Ustawienia',
      'Sprawdź aktualizacje',
      '---',
      'Zakończ'
    ])
  })

  it('says the same in English', () => {
    expect(labels(empty, 'en')).toEqual([
      'Working: 0 · Waiting: 0 · Done: 0',
      '---',
      'Quiet notifications (no sound)',
      'No network calls by the app',
      '---',
      'Show Skribly',
      'Settings',
      'Check for updates',
      '---',
      'Quit'
    ])
  })

  it('shows the counts in the first line', () => {
    const [first] = labels({ ...empty, counts: { working: 3, waiting: 2, done: 1 } }, 'en')
    expect(first).toBe('Working: 3 · Waiting: 2 · Done: 1')
  })

  it('lists at most five inbox items, newest first, each choosing its agent', () => {
    const inbox = Array.from({ length: 8 }, (_, i) => ({
      id: `t${i}`,
      title: `Agent ${i}`,
      reason: (['blocked', 'failed', 'done'] as const)[i % 3],
      since: i * 1000
    }))
    const menu = trayMenuTemplate(mtFor('en'), { ...empty, inbox }, actions)
    const rows = menu.filter((i) => /^(Waiting|Failed|Done) · /.test(i.label ?? ''))
    expect(rows.map((r) => r.label)).toEqual([
      'Failed · Agent 7',
      'Waiting · Agent 6',
      'Done · Agent 5',
      'Failed · Agent 4',
      'Waiting · Agent 3'
    ])
    expect(rows).toHaveLength(MENU_ITEMS_MAX)
    calls.length = 0
    ;(rows[0].click as () => void)()
    expect(calls).toEqual(['inbox:t7'])
  })

  it('lists open and recent projects and shows the chosen one', () => {
    const state = {
      ...empty,
      openProjects: [{ id: 'a', name: 'alpha' }],
      recentProjects: [{ id: 'b', name: 'beta' }]
    }
    const menu = trayMenuTemplate(mtFor('pl'), state, actions)
    expect(labels(state)).toContain('Otwarte projekty')
    expect(labels(state)).toContain('Ostatnie projekty')
    calls.length = 0
    ;(must(menu.find((i) => i.label === 'beta')).click as () => void)()
    expect(calls).toEqual(['project:b'])
  })

  it('leaves out the project sections when there are none', () => {
    expect(labels(empty)).not.toContain('Otwarte projekty')
    expect(labels(empty)).not.toContain('Ostatnie projekty')
  })

  it('cuts long names with an ellipsis and keeps short ones', () => {
    const long = 'x'.repeat(100)
    expect([...cut(long)]).toHaveLength(LABEL_MAX)
    expect(cut(long).endsWith('…')).toBe(true)
    expect(cut('  short \n name ')).toBe('short name')
    const menu = trayMenuTemplate(mtFor('pl'), { ...empty, openProjects: [{ id: 'a', name: long }] }, actions)
    expect(menu.some((i) => i.label === cut(long))).toBe(true)
  })

  it('mirrors the two switches and passes the new value back', () => {
    const menu = trayMenuTemplate(mtFor('pl'), { ...empty, quietNotifications: false, networkOff: true }, actions)
    const quiet = menu.find((i) => i.label === 'Ciche powiadomienia (bez dźwięku)')
    const network = menu.find((i) => i.label === 'Bez połączeń sieciowych aplikacji')
    expect(quiet?.checked).toBe(false)
    expect(network?.checked).toBe(true)
    calls.length = 0
    ;(must(quiet).click as (item: { checked: boolean }) => void)({ checked: true })
    ;(must(network).click as (item: { checked: boolean }) => void)({ checked: false })
    expect(calls).toEqual(['quiet:true', 'network:false'])
  })

  it('shows today usage only when there is a number', () => {
    expect(labels(empty).some((l) => l?.startsWith('Dziś zużyto'))).toBe(false)
    expect(labels({ ...empty, usageToday: 0 }).some((l) => l?.startsWith('Dziś zużyto'))).toBe(false)
    expect(labels({ ...empty, usageToday: 1_250_000 }, 'en')).toContain('Tokens used today: 1.3 M')
  })

  it('omits the update check where the platform has none', () => {
    expect(labels({ ...empty, canCheckUpdates: false })).not.toContain('Sprawdź aktualizacje')
  })

  it('keeps Quit as the last item with its role', () => {
    const menu = trayMenuTemplate(mtFor('pl'), empty, actions)
    expect(menu[menu.length - 1]).toMatchObject({ label: 'Zakończ', role: 'quit' })
  })

  it('never starts or ends with a separator and never doubles one', () => {
    const full: TrayMenuState = {
      ...empty,
      inbox: [{ id: 'x', title: 'x', reason: 'done', since: 1 }],
      openProjects: [{ id: 'a', name: 'a' }],
      recentProjects: [{ id: 'b', name: 'b' }],
      usageToday: 5
    }
    for (const state of [empty, full]) {
      const items = labels(state)
      expect(items[0]).not.toBe('---')
      expect(items[items.length - 1]).not.toBe('---')
      items.forEach((l, i) => expect(l === '---' && items[i - 1] === '---').toBe(false))
    }
  })
})

describe('formatTokens', () => {
  it('shortens large numbers', () => {
    expect(formatTokens(950)).toBe('950')
    expect(formatTokens(1500)).toBe('1.5 k')
    expect(formatTokens(45_000)).toBe('45 k')
    expect(formatTokens(2_000_000)).toBe('2.0 M')
  })
})
