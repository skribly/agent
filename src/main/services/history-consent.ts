/*
 * Stores and asks the per-agent consent that gates reads of an agent's history files.
 *
 * The answers live in Settings.historyConsent. ensureHistoryConsent({ ask: true }) presents one question per agent
 * that has no answer yet, only when a window is open, and writes the reply so the question is not asked again. The
 * question never takes the focus: it opens on the window the person is using, and while the app is in the background
 * it waits until a window of the app next gains the focus (whenFocused), so the view that asked loads after the answer.
 * Callers that run in the background (the tray) pass ask: false, never wait for a question that is still open, and
 * only read agents already allowed. A change of the answers, including one made on the privacy page, drops the usage
 * caches so the next read follows the new answers. Tests of the usage reader do not load this module. Under the
 * end-to-end switch (showsQuietly) nothing is asked, so an agent without an answer stays unread.
 */
import type { AgentId } from '@shared/types'
import { HISTORY_AGENTS } from '@shared/history'
import { normalizeHistoryConsent, type HistoryConsent } from '@shared/history-consent'
import { appFocusSource, whenFocused } from '../focus-wait'
import { showsQuietly } from '../window-show'
import { agentSpec } from './agents'
import { getSettings, onSettingsChange, setSettings } from './settings'
import { mt } from './ui-language'
import { clearUsageCaches } from './usage'

export function getHistoryConsent(): HistoryConsent {
  return normalizeHistoryConsent(getSettings().historyConsent)
}

export function setHistoryConsent(agent: AgentId, allowed: boolean): HistoryConsent {
  const historyConsent = { ...getHistoryConsent(), [agent]: allowed }
  setSettings({ historyConsent })
  return historyConsent
}

let lastKey = JSON.stringify(getHistoryConsent())
onSettingsChange((settings) => {
  const key = JSON.stringify(normalizeHistoryConsent(settings.historyConsent))
  if (key === lastKey) return
  lastKey = key
  clearUsageCaches()
})

let queue: Promise<unknown> = Promise.resolve()

export function ensureHistoryConsent(opts?: { ask?: boolean }): Promise<HistoryConsent> {
  if (opts?.ask !== true) return Promise.resolve(getHistoryConsent())
  const run = queue.then(askMissing)
  queue = run.catch(() => undefined)
  return run
}

async function askMissing(): Promise<HistoryConsent> {
  const next = HISTORY_AGENTS.find((id) => getHistoryConsent()[id] === undefined)
  if (!next) return getHistoryConsent()
  const answer = await promptConsent(next)
  if (answer === undefined) return getHistoryConsent()
  setHistoryConsent(next, answer)
  return askMissing()
}

async function promptConsent(agent: AgentId): Promise<boolean | undefined> {
  if (showsQuietly()) return undefined
  const electron = await import('electron')
  const { BrowserWindow, dialog, app } = electron
  if (typeof dialog.showMessageBox !== 'function') return undefined
  if (!BrowserWindow.getAllWindows().some((w) => w && !w.isDestroyed())) return undefined
  const parent = await whenFocused(appFocusSource(app, BrowserWindow))
  if (!parent || parent.isDestroyed()) return undefined
  const name = agentSpec(agent).name
  const { response } = await dialog.showMessageBox(parent, {
    type: 'question',
    title: 'Skribly Agent',
    message: mt('Czytać pliki historii {0}?', name),
    detail: mt(
      'Tablica użycia, szacunek kosztu i lista sesji czytają pliki historii {0} na tym komputerze. Treść rozmów nie jest nigdzie wysyłana. Możesz zmienić odpowiedź w Ustawieniach, w dziale Prywatność i sieć.',
      name
    ),
    buttons: [mt('Nie zezwalaj'), mt('Zezwól')],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  })
  return response === 1
}
