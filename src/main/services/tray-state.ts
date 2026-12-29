/*
 * Collects the state behind the tray menu and tells the tray when it must be rebuilt.
 *
 * The state is read from what the app already keeps: the sessions and their status (pty.ts), the attention inbox, the
 * projects, the settings and the usage reader with its own cache. Nothing here polls. The menu is rebuilt after a
 * change of a session status, the inbox, the settings, the projects or the display language; changes that come close
 * together are folded into one rebuild, and a rebuild that would produce the same menu is skipped. Today's token count
 * is read at most once a minute, and only as a result of one of those changes, so a hidden window with nothing
 * happening causes no work. When cost is shown in the tray, today's estimated cost is priced from the same report and
 * formatted in the chosen currency, and the budgets are checked in the same step (only when one is set). Open projects are the ones with a session in the Agents view; the recent ones are the
 * rest, pinned first, then the newest added.
 */
import type { TerminalInfo } from '@shared/types'
import { DEFAULT_KINDS, localDay, sumKinds } from '@shared/usage'
import { costRate, costShown, formatMoney, requestUsd, rowCost, toCurrency } from '@shared/cost'
import { checkBudgets, currentPrices } from './cost'
import { onAttention, attentionSnapshot } from './attention'
import { listProjects, onProjectsChange } from './projects'
import { onSettingsChange, getSettings } from './settings'
import { listTerminals, terminalEvents } from './pty'
import { usageRootsFor } from '@shared/history-consent'
import { ensureHistoryConsent } from './history-consent'
import { usageReport } from './usage'
import { onUiLanguageChange, uiLanguage } from './ui-language'
import { MENU_ITEMS_MAX, type TrayMenuState } from '../tray-menu'

const FOLD_MS = 250
const USAGE_TTL_MS = 60_000

let usageToday: number | undefined
let costToday: string | undefined
let usageAt = 0
let usageBusy = false

const isAgentSession = (t: TerminalInfo): boolean => !t.hidden && (Boolean(t.agent) || t.kind !== 'shell')

async function refreshUsage(changed: () => void): Promise<void> {
  if (usageBusy || Date.now() - usageAt < USAGE_TTL_MS) return
  usageBusy = true
  usageAt = Date.now()
  try {
    const settings = getSettings()
    const prices = currentPrices(settings)
    const report = await usageReport(prices, usageRootsFor(await ensureHistoryConsent({ ask: false })))
    const today = report.days.find((d) => d.date === localDay(Date.now(), report.timeZone))
    const total = today ? today.rows.reduce((sum, row) => sum + sumKinds(row, DEFAULT_KINDS), 0) : 0
    const next = total > 0 ? total : undefined
    let money: string | undefined
    if (next && today && costShown(settings.cost, 'tray')) {
      const usd = today.rows.reduce(
        (sum, row) => sum + rowCost(row, row.agent, row.model, prices, requestUsd(settings.cost)).total,
        0
      )
      const rate = costRate(settings.cost)
      const lang = uiLanguage()
      money = formatMoney(toCurrency(usd, rate), {
        currency: rate.currency,
        locale: lang === 'pl' ? 'pl-PL' : lang,
        decimals: settings.cost.decimals,
        tiny: settings.cost.tiny
      })
    }
    if (next !== usageToday || money !== costToday) {
      usageToday = next
      costToday = money
      changed()
    }
    void checkBudgets().catch(() => undefined)
  } catch {
    usageToday = undefined
    costToday = undefined
  } finally {
    usageBusy = false
  }
}

export function collectTrayState(canCheckUpdates: boolean): TrayMenuState {
  const terminals = listTerminals()
  const titles = new Map(terminals.map((t) => [t.id, t.title]))
  const entries = attentionSnapshot().entries
  const settings = getSettings()
  const openIds = new Set(terminals.filter((t) => !t.hidden && t.projectId).map((t) => t.projectId as string))
  const projects = listProjects()
  const open = projects.filter((p) => openIds.has(p.id))
  const recent = projects
    .filter((p) => !openIds.has(p.id) && !p.archived)
    .toSorted((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.addedAt.localeCompare(a.addedAt))
    .slice(0, MENU_ITEMS_MAX)
  return {
    counts: {
      working: terminals.filter((t) => isAgentSession(t) && t.status === 'working').length,
      waiting: entries.filter((e) => e.reason !== 'done').length,
      done: entries.filter((e) => e.reason === 'done').length
    },
    inbox: entries.map((e) => ({
      id: e.id,
      title: titles.get(e.id) || e.line || e.id,
      reason: e.reason,
      since: e.since
    })),
    openProjects: open.map((p) => ({ id: p.id, name: p.name })),
    recentProjects: recent.map((p) => ({ id: p.id, name: p.name })),
    quietNotifications: !settings.quiet.sound,
    networkOff: settings.networkOff === true,
    usageToday,
    ...(costToday ? { costToday } : {}),
    canCheckUpdates
  }
}

export function watchTray(rebuild: (state: TrayMenuState) => void, canCheckUpdates: boolean): () => void {
  let timer: NodeJS.Timeout | undefined
  let last = ''
  const run = (): void => {
    timer = undefined
    const state = collectTrayState(canCheckUpdates)
    const key = JSON.stringify([uiLanguage(), state])
    if (key === last) return
    last = key
    rebuild(state)
  }
  const schedule = (): void => {
    if (!timer) timer = setTimeout(run, FOLD_MS)
  }
  const onChange = (): void => {
    schedule()
    void refreshUsage(schedule)
  }
  const offs = [
    onAttention(onChange),
    onSettingsChange(onChange),
    onProjectsChange(onChange),
    onUiLanguageChange(onChange)
  ]
  terminalEvents.on('status', onChange)
  schedule()
  return () => {
    clearTimeout(timer)
    offs.forEach((off) => off())
    terminalEvents.off('status', onChange)
  }
}
