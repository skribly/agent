/*
 * The attention inbox of the Agents view and the live region that announces its count.
 *
 * The list shows every agent session that waits for the person (a question or a permission, an error, a result not seen
 * yet), newest first, with the agent, the project, the task, the last line of meaning and how long it has waited. It
 * reads the list that the main process sends as the attention:update event, so it never polls. It works from the
 * keyboard: the arrows move between rows, Enter or a digit opens the pane, S marks a row as seen and Escape leaves.
 * Rows join the entries with their live sessions and leave out those that are gone or hidden. The waited times are
 * refreshed by a timer that runs only while the window is visible. The live region speaks when the count changes,
 * never on the first load and never with a sound. Sessions that were left for days stand below in a list of their own
 * (LeftSessions.tsx); a question that was seen and left moves there. Chats whose answer
 * nobody has read have a list of their own, because a chat has no terminal to be marked. The arrows go through all lists.
 */
import { Inbox } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AttentionEntry, AttentionReason } from '@shared/attention'
import { isAway, type SessionParks } from '@shared/session-park'
import type { LocalTask, TerminalInfo, TrackerChange } from '@shared/types'
import { waitingTasks, type WaitingReason } from '@shared/waiting-tasks'
import { api, on } from '../lib/api'
import { tr } from '../i18n/current'
import { ago, dateTime as fullStamp } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { chatStatus, markChatSeen, useChats, waitingChats } from '../store/chats'
import { LeftSessions, useLeftSessions } from './LeftSessions'
import { StateChip } from './StateChip'
import { AgentAvatar, Empty } from './ui'
import { Button } from '@skribly/ui/actions'

export const REASON_LABEL: Record<AttentionReason, string> = {
  blocked: 'czeka na odpowiedź',
  failed: 'zakończył się błędem',
  done: 'skończył'
}

export const WAITING_LABEL: Record<WaitingReason, string> = {
  changed: 'zmiana w trackerze',
  review: 'czeka na przegląd',
  finished: 'gotowe, do archiwum'
}

const DOT: Record<AttentionReason, string> = { blocked: 'blocked', failed: 'exited', done: 'done' }

export interface InboxRow {
  entry: AttentionEntry
  terminal: TerminalInfo
}

export function inboxRows(
  entries: AttentionEntry[],
  terminals: TerminalInfo[],
  parks: SessionParks = {},
  now = Date.now()
): InboxRow[] {
  const byId = new Map(terminals.map((t) => [t.id, t]))
  return entries.flatMap((entry) => {
    const terminal = byId.get(entry.id)
    return terminal && !terminal.hidden && !isAway(parks[entry.id], now) ? [{ entry, terminal }] : []
  })
}

function useClock(every = 30_000): void {
  const [, setNow] = useState(() => Date.now())
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined
    const stop = () => {
      clearInterval(timer)
      timer = undefined
    }
    const sync = () => {
      stop()
      if (document.visibilityState !== 'visible') return
      setNow(Date.now())
      timer = setInterval(() => setNow(Date.now()), every)
    }
    if (document.visibilityState === 'visible') timer = setInterval(() => setNow(Date.now()), every)
    document.addEventListener('visibilitychange', sync)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [every])
}

export const announcementFor = (count: number): string =>
  count ? `${tr('Czeka na Ciebie')}: ${count}` : tr('Nikt na Ciebie nie czeka')

export function AttentionAnnouncer() {
  const parks = useApp((s) => s.parks)
  const answers = useChats((s) => waitingChats(s.chats, parks).length)
  const count = useApp((s) => s.attentionCount) + answers
  const ready = useApp((s) => s.ready)
  const previous = useRef<number | undefined>(undefined)
  const [text, setText] = useState('')
  useEffect(() => {
    if (!ready) return
    if (previous.current !== undefined && previous.current !== count) setText(announcementFor(count))
    previous.current = count
  }, [count, ready])
  return (
    <output className="sr-only" aria-live="polite" aria-atomic="true" data-no-i18n>
      {text}
    </output>
  )
}

interface Props {
  onOpen: (id: string) => void
  onClose: () => void
}

const markSeen = (ids: string[]) => void attempt(() => Promise.all(ids.map((id) => api.termSeen(id))))

export function AttentionInbox({ onOpen, onClose }: Props) {
  const attention = useApp((s) => s.attention)
  const terminals = useApp((s) => s.terminals)
  const parks = useApp((s) => s.parks)
  const projects = useApp((s) => s.projects)
  useClock()
  const next = useRef(0)
  const list = useRef<HTMLUListElement>(null)
  const chatList = useRef<HTMLUListElement>(null)
  const leftList = useRef<HTMLUListElement>(null)
  const left = useLeftSessions()
  const back = useRef<HTMLButtonElement>(null)
  const rows = useMemo(() => {
    const away = new Set(left.map((s) => s.id))
    const all = inboxRows(attention, terminals, parks).filter((r) => !away.has(r.entry.id))
    return [...all.filter((r) => !r.entry.seen), ...all.filter((r) => r.entry.seen)]
  }, [attention, terminals, parks, left])
  const setView = useApp((s) => s.setView)
  const setProject = useApp((s) => s.setProject)
  const [local, setLocal] = useState<LocalTask[]>([])
  const [changes, setChanges] = useState<TrackerChange[]>([])
  useEffect(() => {
    const load = () => {
      void api.localTasks().then(setLocal, () => undefined)
      void api.trackerChanges().then(setChanges, () => undefined)
    }
    load()
    const off = on('tracker:changes', (p) => setChanges(p.changes))
    window.addEventListener('focus', load)
    return () => {
      off()
      window.removeEventListener('focus', load)
    }
  }, [])
  const waiting = useMemo(() => waitingTasks(local, changes), [local, changes])
  const chats = useChats((s) => s.chats)
  const answers = waitingChats(chats, parks)
  const unseen = rows.filter((r) => !r.entry.seen).length + answers.length
  const seenable = rows.filter((r) => r.entry.reason !== 'blocked')

  const lists = () => [list.current, chatList.current, leftList.current]
  const buttons = (): HTMLButtonElement[] =>
    lists().flatMap((ul) => Array.from(ul?.querySelectorAll<HTMLButtonElement>('button.inbox-open') ?? []))
  useEffect(() => {
    if (lists().some((ul) => ul?.contains(document.activeElement))) return
    const all = buttons()
    if (all.length) all[Math.min(next.current, all.length - 1)].focus()
    else back.current?.focus()
  }, [rows.length, answers.length, left.length])

  const key = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !e.currentTarget.contains(e.target as Node)) return
    const all = buttons()
    const at = all.findIndex((b) => b === document.activeElement)
    const row = at >= 0 ? rows[at] : undefined
    if (e.key === 'ArrowDown') all[Math.min(at + 1, all.length - 1)]?.focus()
    else if (e.key === 'ArrowUp') all[Math.max(at - 1, 0)]?.focus()
    else if (e.key === 'Home') all[0]?.focus()
    else if (e.key === 'End') all[all.length - 1]?.focus()
    else if (/^[1-9]$/.test(e.key) && rows[Number(e.key) - 1]) onOpen(rows[Number(e.key) - 1].entry.id)
    else if (e.key.toLowerCase() === 's' && row && row.entry.reason !== 'blocked') {
      next.current = at
      markSeen([row.entry.id])
    } else if (e.key.toLowerCase() === 's' && answers[at - rows.length]) {
      next.current = at
      markChatSeen(answers[at - rows.length].id)
    } else if (e.key === 'Escape') onClose()
    else return
    e.preventDefault()
  }

  return (
    <section className="inbox" aria-labelledby="inbox-title" onKeyDown={key}>
      <div className="row inbox-head">
        <h2 id="inbox-title" className="grow">
          Czeka na Ciebie ({unseen})
        </h2>
        <span className="muted small inbox-hint">
          Strzałki wybierają, Enter albo cyfra otwiera panel, S oznacza jako obejrzane, Esc wraca.
        </span>
        {seenable.length + answers.length > 1 && (
          <Button
            variant="outline"
            size="sm"
            onPress={() => {
              next.current = 0
              markSeen(seenable.map((r) => r.entry.id))
              answers.forEach((c) => markChatSeen(c.id))
            }}
          >
            Oznacz wszystko jako obejrzane
          </Button>
        )}
        <Button ref={back} variant="outline" size="sm" onPress={onClose}>
          Wróć do paneli
        </Button>
      </div>
      {rows.length ? (
        <ul ref={list} className="inbox-list" aria-label="Sesje, które czekają na Ciebie">
          {rows.map(({ entry, terminal: t }, i) => {
            const project =
              projects.find((p) => p.id === t.projectId)?.name || t.cwd.split(/[\\/]/).findLast(Boolean) || ''
            const title = t.name ? `@${t.name}` : t.title
            const iso = new Date(entry.since).toISOString()
            return (
              <li key={entry.id} className={`inbox-item r-${entry.reason}${entry.seen ? ' is-seen' : ''}`}>
                <button
                  type="button"
                  className="inbox-open"
                  onClick={() => onOpen(entry.id)}
                  aria-keyshortcuts={i < 9 ? String(i + 1) : undefined}
                >
                  <AgentAvatar id={t.agent || t.kind} size={20} />
                  <span className="inbox-main">
                    <span className="inbox-top">
                      <strong className="ellipsis">{title}</strong>
                      <span className={`state s-${DOT[entry.reason]}`}>
                        <span className={`status-dot ${DOT[entry.reason]}`} /> {REASON_LABEL[entry.reason]}
                        {entry.seen && <span className="muted"> · {tr('obejrzane, nadal czeka')}</span>}
                      </span>
                      <span className="tiny muted ellipsis">{project}</span>
                      {t.taskKey && (
                        <span className="badge" translate="no">
                          {t.taskKey}
                        </span>
                      )}
                    </span>
                    <span className="inbox-line" translate="no">
                      {entry.line || '…'}
                    </span>
                  </span>
                  <time className="tiny muted" dateTime={iso} title={fullStamp(new Date(entry.since))}>
                    {ago(iso)}
                  </time>
                  {i < 9 && <kbd aria-hidden="true">{i + 1}</kbd>}
                </button>
                {entry.reason === 'blocked' ? (
                  <span className="inbox-seen" aria-hidden="true" />
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="inbox-seen"
                    onPress={() => markSeen([entry.id])}
                    aria-label={`${tr('Oznacz jako obejrzane')}: ${title}`}
                  >
                    Obejrzane
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      ) : waiting.length || left.length || answers.length ? null : (
        <Empty
          icon={<Inbox />}
          title="Nikt na Ciebie nie czeka"
          text="Gdy agent poprosi o zgodę, zakończy się błędem albo skończy pracę, pojawi się tutaj."
        />
      )}
      {answers.length > 0 && (
        <>
          <h3 className="inbox-sub">Czaty z nową odpowiedzią ({answers.length})</h3>
          <ul ref={chatList} className="inbox-list" aria-label="Czaty z nową odpowiedzią">
            {answers.map((c, i) => (
              <li key={c.id} className={`inbox-item r-${c.failed ? 'failed' : 'done'}`}>
                <button type="button" className="inbox-open" onClick={() => onOpen(c.id)}>
                  <AgentAvatar id={c.agent} size={20} />
                  <span className="inbox-main">
                    <span className="inbox-top">
                      <strong className="ellipsis" translate="no">
                        {c.title}
                      </strong>
                      <StateChip status={chatStatus(c)} />
                      <span className="tiny muted ellipsis" translate="no">
                        {c.cwd.split(/[\\/]/).findLast(Boolean) || ''}
                      </span>
                    </span>
                    <span className="inbox-line" translate="no">
                      {c.messages.findLast((m) => m.text.trim())?.text.slice(0, 160) || '…'}
                    </span>
                  </span>
                </button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="inbox-seen"
                  onPress={() => {
                    next.current = rows.length + i
                    markChatSeen(c.id)
                  }}
                  aria-label={`${tr('Oznacz jako obejrzane')}: ${c.title}`}
                >
                  Obejrzane
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      <LeftSessions
        left={left}
        listRef={leftList}
        onOpen={onOpen}
        onAct={(index) => (next.current = rows.length + answers.length + index)}
      />
      {waiting.length > 0 && (
        <>
          <h3 className="inbox-sub">Zadania, które czekają na Ciebie ({waiting.length})</h3>
          <ul className="inbox-list" aria-label="Zadania, które czekają na Ciebie">
            {waiting.map((w) => (
              <li
                key={`${w.projectId}:${w.key}`}
                className={`inbox-item r-${w.reason === 'changed' ? 'blocked' : 'done'}`}
              >
                <button
                  type="button"
                  className="inbox-open"
                  onClick={() => {
                    setProject(w.projectId)
                    setView('tasks')
                  }}
                >
                  <span className="inbox-main">
                    <span className="inbox-top">
                      <strong className="ellipsis">{w.title}</strong>
                      <span className="state">{WAITING_LABEL[w.reason]}</span>
                      <span className="badge" translate="no">
                        {w.key}
                      </span>
                      <span className="tiny muted ellipsis">
                        {projects.find((p) => p.id === w.projectId)?.name || ''}
                      </span>
                    </span>
                  </span>
                  <time className="tiny muted" dateTime={w.since} title={fullStamp(new Date(w.since))}>
                    {ago(w.since)}
                  </time>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
