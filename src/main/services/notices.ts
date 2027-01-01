/*
 * Raises the operating-system notifications of agent sessions so that they respect attention.
 *
 * The decision is made by the pure rules in @shared/quiet. This service adds what needs Electron: the focus of the
 * windows (for a session in a window of its own, of that window), the panes the renderer reports as visible, the held notices and a single timer that exists only while
 * notices wait. A notification for one session opens that session, a folded one says how many sessions wait and opens
 * the attention inbox. Nothing here polls.
 * The renderer reports the panes on screen and the list replaces the previous one. A session that blocked or finished
 * a turn gets a notification, folded with its neighbours, or none; Settings (notifyEvents) can switch off either event. A
 * message from the tracker that waits for a click follows the event of a decision, and its text is never shown. So does an
 * agent that keeps running a failing command; the notification does not name the command.
 */
import { BrowserWindow, Notification, app } from 'electron'
import { approvalBody, notificationOptions } from '@shared/approval'
import { emit } from '../bus'
import { sessionWindow, showSessionWindow } from '../session-windows'
import { mt } from './ui-language'
import { getSettings } from './settings'
import { answerApproval, approvalOf } from './approvals'
import { attentionSnapshot } from './attention'
import { decideNotice, dueAt, fold, hold, type Folder, type Notice } from '@shared/quiet'
import { notifiesOn } from '@shared/preferences'

let visible = new Set<string>()
let state: Folder
let timer: NodeJS.Timeout | undefined

export function setVisiblePanes(ids: string[]): void {
  visible = new Set(ids)
}

export const paneVisible = (id: string): boolean => visible.has(id)

const windowFocused = (): boolean => BrowserWindow.getAllWindows().some((w) => w.isFocused())

const onScreen = (id: string): boolean => sessionWindow(id)?.isFocused() ?? (windowFocused() && visible.has(id))

function reveal(): BrowserWindow | undefined {
  const win = BrowserWindow.getAllWindows()[0]
  win?.show()
  win?.focus()
  return win
}

function tellAlreadyAnswered(sound: boolean): void {
  new Notification({
    title: mt('Już odpowiedziano'),
    body: mt('To pytanie nie jest już na ekranie, więc nic nie wysłano.'),
    silent: !sound
  }).show()
}

function show(single: Notice | undefined, count: number): void {
  if (!Notification.isSupported()) return
  const sound = getSettings().quiet.sound
  const approval = single?.status === 'blocked' ? approvalOf(single.id) : undefined
  const offered = process.platform === 'darwin' && approval ? notificationOptions(approval) : []
  const actions = offered.map((o) => ({ type: 'button' as const, text: o.label }))
  const n = single
    ? new Notification({
        title:
          single.status === 'done'
            ? mt('{0} skończył', single.title)
            : single.status === 'retry'
              ? mt('{0} powtarza polecenie z błędem', single.title)
              : mt('{0} czeka na decyzję', single.title),
        body: approval
          ? approvalBody(approval)
          : single.status === 'blocked'
            ? mt('Agent prosi o zgodę albo odpowiedź. Kliknij, żeby przejść do panelu.')
            : single.status === 'message'
              ? mt('Czeka wiadomość ze Skribly Trackera. Kliknij, żeby przejść do panelu.')
              : single.status === 'retry'
                ? mt('Możesz zatrzymać agenta albo pozwolić mu pracować dalej. Kliknij, żeby przejść do panelu.')
                : mt('Agent zakończył turę. Kliknij, żeby zobaczyć wynik.'),
        silent: !sound,
        ...(actions.length ? { actions } : {})
      })
    : new Notification({
        title:
          count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14)
            ? mt('{0} sesje czekają na Ciebie', count)
            : mt('{0} sesji czeka na Ciebie', count),
        body: mt('Kliknij, żeby otworzyć skrzynkę uwagi.'),
        silent: !sound
      })
  if (single && approval)
    n.on('action', (_event, index) => {
      const option = offered[index]
      if (!option) return
      void answerApproval(single.id, approval.fingerprint, option.kind).then((result) => {
        if (!result.ok && result.reason === 'already-answered') tellAlreadyAnswered(sound)
        return undefined
      })
    })
  n.on('click', () => {
    if (single && showSessionWindow(single.id)) return
    reveal()
    if (single) emit('notify:click', { terminalId: single.id })
    else emit('notify:inbox', {})
  })
  n.show()
  if (process.platform === 'darwin') app.dock?.bounce('informational')
}

const stillWaits = (n: Notice): boolean => {
  if (onScreen(n.id)) return false
  if (n.waits) return n.waits()
  return attentionSnapshot().entries.some((e) => e.id === n.id)
}

function flush(): void {
  timer = undefined
  const held = (state?.held ?? []).filter(stillWaits)
  state = undefined
  const shown = fold(held)
  if (!shown) return
  if (shown.kind === 'single') show(shown.notice, 1)
  else show(undefined, shown.count)
}

export function noticeSession(
  notice: Notice,
  who: { agent?: string; projectId?: string },
  now: number = Date.now()
): void {
  const settings = getSettings()
  const verdict = decideNotice({
    enabled: settings.notifications,
    windowFocused: windowFocused(),
    paneVisible: onScreen(notice.id),
    agent: who.agent,
    projectId: who.projectId,
    quiet: settings.quiet
  })
  if (!verdict.show || !notifiesOn(notice.status, settings.notifyEvents)) return
  state = hold(state, notice, now)
  if (!timer) timer = setTimeout(flush, Math.max(0, dueAt(state) - now))
}
