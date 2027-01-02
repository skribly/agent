/*
 * The reminder about agent sessions that were left without a snooze: a part of the attention inbox and one message.
 *
 * useLeftSessions gives the sessions of the Agents view in which nothing happened for the number of days chosen in
 * Settings (src/shared/session-left.ts), and LeftCount shows their number on the Inbox button in a component of its
 * own, so the whole view is not drawn again. LeftSessions lists them in the inbox: a press on a row opens the session,
 * which counts as coming back to it, and beside it stand the two other ways out, a snooze and the mark of a settled
 * session, both with the usual Undo. LeftSessionsAlarm reads the times of the last activity when the app starts, when
 * the window is shown again, for a new session and every ten minutes while the window is visible, and says once about a
 * session that was left; what was said is kept in this browser profile, so a restart does not say it again. With the
 * setting on "Never" it reads nothing.
 */
import { CheckCheck, Clock } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import type { AttentionEntry } from '@shared/attention'
import { laterActivity, leftNews, leftSessions, type LeftCandidate, type LeftSession } from '@shared/session-left'
import { nextWeekMorning, tomorrowMorning, type SessionParks, type SnoozeUntil } from '@shared/session-park'
import type { TerminalInfo } from '@shared/types'
import { Button } from '@skribly/ui/actions'
import { tr } from '../i18n/current'
import { api, on } from '../lib/api'
import { ago, dateTime as fullStamp } from '../lib/format'
import { openSettingsSection } from '../lib/settings-section'
import { visiblePoll } from '../lib/visible-poll'
import { attempt, useApp } from '../store/app'
import { isUnseen, useChats, type Chat } from '../store/chats'
import { Popover } from './AgentToolbar'
import { parkSessions, settleSessions, useNow } from './SessionParkControls'
import { AgentAvatar } from './ui'

const CHECK_MS = 10 * 60_000
const TOLD_KEY = 'skribly.sessions.left'

const SNOOZES: ReadonlyArray<{ label: string; until: (now: number) => SnoozeUntil }> = [
  { label: 'Do jutra rano', until: tomorrowMorning },
  { label: 'Na tydzień', until: nextWeekMorning },
  { label: 'Na stałe', until: () => 'forever' }
]

const inAgentsView = (chat: Chat): boolean => !chat.dock && !chat.archived && chat.messages.length > 0

const asCandidate = (chat: Chat): LeftCandidate => ({
  id: chat.id,
  status: chat.busy ? 'working' : 'idle',
  kind: chat.agent,
  agent: chat.agent
})

interface Known {
  terminals: TerminalInfo[]
  chats: Chat[]
  attention: AttentionEntry[]
  parks: SessionParks
  activity: Record<string, number>
  days: number
}

const leftOf = ({ terminals, chats, attention, ...rules }: Known, now: number): LeftSession[] =>
  leftSessions([...terminals, ...chats.filter(inAgentsView).map(asCandidate)], {
    ...rules,
    now,
    unseen: new Set([...attention.filter((entry) => !entry.seen), ...chats.filter(isUnseen)].map(({ id }) => id))
  })

export function useLeftSessions(): LeftSession[] {
  const days = useApp((s) => s.settings?.remindAfterDays ?? 0)
  const terminals = useApp((s) => s.terminals)
  const parks = useApp((s) => s.parks)
  const activity = useApp((s) => s.activity)
  const attention = useApp((s) => s.attention)
  const chats = useChats((s) => s.chats)
  const now = useNow(CHECK_MS)
  return useMemo(
    () => leftOf({ terminals, chats, attention, parks, activity, days }, now),
    [now, days, terminals, parks, activity, attention, chats]
  )
}

export function LeftCount() {
  const { length } = useLeftSessions()
  if (!length) return null
  return (
    <span className="badge">
      <span className="sr-only">Zostawione sesje: </span>
      {length}
    </span>
  )
}

const titleOf = (id: string): string => {
  const terminal = useApp.getState().terminals.find((t) => t.id === id)
  return terminal
    ? terminal.name
      ? `@${terminal.name}`
      : terminal.title
    : (useChats.getState().chats.find((c) => c.id === id)?.title ?? id)
}

const told = (): Record<string, number> => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(TOLD_KEY) ?? '{}')
    return saved && typeof saved === 'object' ? (saved as Record<string, number>) : {}
  } catch {
    return {}
  }
}

function announce(): void {
  const app = useApp.getState()
  const { parks, settings, inboxOpen, view, toast, set } = app
  const known = { ...app, chats: useChats.getState().chats, days: settings?.remindAfterDays ?? 0 }
  const next = leftNews(leftOf(known, Date.now()), parks, told())
  if (!next.news.length || settings?.notifyEvents.toasts === false) return
  localStorage.setItem(TOLD_KEY, JSON.stringify(next.told))
  if (inboxOpen && view === 'agents') return
  const [one] = next.news
  toast(
    'info',
    next.news.length === 1
      ? tr('Zostawiona sesja: {0}.').replace('{0}', () => titleOf(one))
      : tr('Zostawione sesje: {0}.').replace('{0}', String(next.news.length)),
    { label: 'Pokaż', run: () => set({ view: 'agents', inboxOpen: true }) }
  )
}

async function readActivity(): Promise<void> {
  await useChats.getState().load()
  const ids = [...useApp.getState().terminals, ...useChats.getState().chats.filter(inAgentsView)].map((s) => s.id)
  if (!ids.length) return
  const read = await api.sessionActivity(ids)
  useApp.getState().set({ activity: laterActivity(useApp.getState().activity, read) })
  announce()
}

export function LeftSessionsAlarm() {
  const ready = useApp((s) => s.ready)
  const reminds = useApp((s) => Boolean(s.settings?.remindAfterDays))
  const fresh = useApp((s) => s.terminals.some((t) => !(t.id in s.activity)))
  useEffect(
    () =>
      on('session:activity', ({ id, at }) =>
        useApp.getState().set({ activity: laterActivity(useApp.getState().activity, { [id]: at }) })
      ),
    []
  )
  useEffect(() => (ready && reminds ? visiblePoll(readActivity, CHECK_MS) : undefined), [ready, reminds])
  useEffect(() => {
    if (ready && reminds && fresh) void readActivity().catch(() => undefined)
  }, [ready, reminds, fresh])
  return null
}

interface Props {
  left: LeftSession[]
  listRef: React.Ref<HTMLUListElement>
  onOpen: (id: string) => void
  onAct: (index: number) => void
}

export function LeftSessions({ left, listRef, onOpen, onAct }: Props) {
  const terminals = useApp((s) => s.terminals)
  const projects = useApp((s) => s.projects)
  const setView = useApp((s) => s.setView)
  const chats = useChats((s) => s.chats)
  if (!left.length) return null
  const open = (id: string) => {
    void attempt(() => api.sessionUsed(id))
    onOpen(id)
  }
  const act = (index: number, run: () => Promise<void>) => {
    onAct(index)
    void attempt(run)
  }
  return (
    <section className="left-sessions" aria-labelledby="left-sessions-title">
      <div className="left-head">
        <h3 id="left-sessions-title" className="grow">
          Zostawione sesje ({left.length})
        </h3>
        <Button variant="ghost" size="sm" onPress={() => openSettingsSection('control', setView, 'sessions')}>
          Kiedy przypominać
        </Button>
        <p className="muted small">
          Dawno nic się w nich nie działo. Wróć do sesji, odłóż ją albo oznacz jako załatwioną.
        </p>
      </div>
      <ul ref={listRef} className="inbox-list" aria-labelledby="left-sessions-title">
        {left.map(({ id, since }, index) => {
          const terminal = terminals.find((t) => t.id === id)
          const chat = chats.find((c) => c.id === id)
          const place = terminal ?? chat
          const title = titleOf(id)
          const iso = new Date(since).toISOString()
          const project =
            projects.find((p) => p.id === place?.projectId)?.name || place?.cwd.split(/[\\/]/).findLast(Boolean) || ''
          return (
            <li key={id} className="inbox-item left-item">
              <button type="button" className="inbox-open" onClick={() => open(id)}>
                <AgentAvatar id={terminal?.agent || terminal?.kind || chat?.agent || 'shell'} size={20} />
                <span className="inbox-main">
                  <span className="inbox-top">
                    <strong className="ellipsis" translate="no">
                      {title}
                    </strong>
                    {terminal?.status === 'blocked' && (
                      <span className="state s-blocked">
                        <span className="status-dot blocked" /> <span>czeka na odpowiedź</span>
                      </span>
                    )}
                    {terminal?.taskKey && (
                      <span className="badge" translate="no">
                        {terminal.taskKey}
                      </span>
                    )}
                    <span className="tiny muted ellipsis" translate="no">
                      {project}
                    </span>
                  </span>
                  <span className="small muted">
                    <span>Ostatni ruch:</span>{' '}
                    <time dateTime={iso} title={fullStamp(new Date(since))}>
                      {ago(iso)}
                    </time>
                  </span>
                </span>
              </button>
              <span className="left-actions">
                <Popover
                  label="Odłóż sesję"
                  shown={title}
                  width={200}
                  button={
                    <>
                      <Clock size={13} /> Odłóż
                    </>
                  }
                >
                  {(close) =>
                    SNOOZES.map(({ label, until }) => (
                      <button
                        key={label}
                        type="button"
                        className="tb-item"
                        onClick={() => {
                          close()
                          act(index, () => parkSessions([id], { snoozeUntil: until(Date.now()) }))
                        }}
                      >
                        {label}
                      </button>
                    ))
                  }
                </Popover>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`${tr('Oznacz sesję jako załatwioną')}: ${title}`}
                  onPress={() => act(index, () => settleSessions([id]))}
                >
                  <CheckCheck size={13} /> Załatwiona
                </Button>
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
