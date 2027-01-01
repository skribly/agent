/*
 * The session history: one list of the past sessions of the agents whose own files the app reads, for the open
 * project or for all projects, with search by text and a filter by agent.
 *
 * - Read only. The list comes from the main process, which reads the head of each agent's own session file; the
 *   first line of a session is shown here and in the Agent work view, and nowhere else.
 * - Everything works from the keyboard: the search box owns the arrow keys (the list is a combobox listbox),
 *   Enter resumes the marked session, and the filters are ordinary controls in the tab order.
 * - Choosing a session reopens it in its own folder with the agent's resume command, built in the main process
 *   from fixed parts and a checked id. An agent without a resume command, or a session whose agent has none,
 *   offers a new session in that folder instead; a folder that is gone says so and offers nothing.
 * - A search is remembered when a session found with it is opened. The last searches show under the search box while it
 *   is empty, so one of them can be picked again, and they can be cleared. They stay in localStorage on this computer.
 * - Nothing runs on its own: the list is read when the window opens and when the person presses refresh.
 * - "Szukaj w wiadomościach" also looks for the words in the messages of the listed sessions (HistoryMessages.tsx). The
 *   sessions found that way come after the others and show the part of the message with the hit.
 * - "Otwórz w" chooses a terminal pane or an in-app chat. A chat keeps the session id, so the next message continues
 *   that session through the agent's headless resume; its title is the agent and a short id, not the first line.
 *   With Ustawienia → Prywatność → "Wczytuj wcześniejsze wiadomości" on, the chat also shows the last messages.
 */
import { FolderOpen, GitBranch, History, RefreshCw, Search } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react'
import type { HistoryResult, HistorySession } from '@shared/types'
import { HISTORY_AGENTS, filterSessions, sumTokens, type HistoryFilter } from '@shared/history'
import { messageOnly, searchTerms, SEARCH_QUERY_MAX } from '@shared/history-search'
import { readRecentSearches, rememberSearch } from '@shared/recent-searches'
import { canOpenInChat, importNote, importTitle, readTarget, type HistoryTarget } from '@shared/history-import'
import { useChats } from '../store/chats'
import { tr } from '../i18n/current'
import { api } from '../lib/api'
import { clock, dateTime, plural, tokens } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { MessageSnippet, messageSearchNote, useMessageSearch } from './HistoryMessages'
import { AgentAvatar, Choice, Modal } from './ui'
import { Button, ToggleButton } from '@skribly/ui/actions'
import { Segmented } from '@skribly/ui/navigation'

const TARGET_KEY = 'skribly.history.target'
const RECENT_KEY = 'skribly.history.recentSearches'

const loadRecent = (): string[] => {
  try {
    return readRecentSearches(localStorage.getItem(RECENT_KEY))
  } catch {
    return []
  }
}

const saveRecent = (list: string[]): void => {
  try {
    if (list.length) localStorage.setItem(RECENT_KEY, JSON.stringify(list))
    else localStorage.removeItem(RECENT_KEY)
  } catch {}
}

const stamp = (t: number): string => {
  try {
    return dateTime(new Date(t))
  } catch {
    return new Date(t).toISOString()
  }
}
const timeOnly = (t: number): string => {
  try {
    return clock(new Date(t))
  } catch {
    return ''
  }
}
const sameDay = (a: number, b: number): boolean => new Date(a).toDateString() === new Date(b).toDateString()
const span = (s: HistorySession): string =>
  sameDay(s.startedAt, s.endedAt)
    ? `${stamp(s.startedAt)} – ${timeOnly(s.endedAt)}`
    : `${stamp(s.startedAt)} – ${stamp(s.endedAt)}`

const agentName = (agents: readonly { id: string; name: string }[], id: string): string =>
  agents.find((a) => a.id === id)?.name || id

export function SessionHistory({ onClose }: { onClose: () => void }) {
  const agents = useApp((s) => s.agents)
  const [target, setTarget] = useState<HistoryTarget>(() => {
    try {
      return readTarget(localStorage.getItem(TARGET_KEY))
    } catch {
      return 'terminal'
    }
  })
  const projects = useApp((s) => s.projects)
  const projectId = useApp((s) => s.projectId)
  const current = projects.find((p) => p.id === projectId)
  const [data, setData] = useState<HistoryResult>()
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [recent, setRecent] = useState<string[]>(loadRecent)
  const remember = () => {
    if (!query.trim()) return
    setRecent((list) => {
      const next = rememberSearch(list, query)
      saveRecent(next)
      return next
    })
  }
  const [agent, setAgent] = useState('all')
  const [scope, setScope] = useState<'project' | 'all'>(current ? 'project' : 'all')
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState(false)
  const latest = useRef(0)
  const list = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLInputElement>(null)
  const listId = useId()

  const read = () => {
    const mine = ++latest.current
    return api
      .historyList()
      .then((result) => {
        if (mine === latest.current) {
          setData(result)
          setActive(0)
        }
        return undefined
      })
      .catch(() => mine === latest.current && setFailed(true))
      .finally(() => mine === latest.current && setLoading(false))
  }
  const refresh = () => {
    setLoading(true)
    setFailed(false)
    void read()
  }
  const readOnOpen = useEffectEvent(() => void read())
  useEffect(() => readOnOpen(), [])

  const name = (id: string) => agentName(agents, id)
  const project = scope === 'project' && current ? current.path : ''
  const filter = useMemo<HistoryFilter>(
    () => ({ query, agent: agent === 'all' ? 'all' : (agent as HistorySession['agent']), project }),
    [query, agent, project]
  )
  const messages = useMessageSearch(filter, data)
  const { matches } = messages
  const shown = useMemo(() => {
    const nameOf = (id: string) => agentName(agents, id)
    const all = data?.sessions || []
    return [...filterSessions(all, filter, nameOf), ...messageOnly(all, filter, matches, nameOf)]
  }, [data, filter, matches, agents])
  const present = useMemo(() => HISTORY_AGENTS.filter((id) => data?.sessions.some((s) => s.agent === id)), [data])
  const unread = (data?.unread || []).map(name)
  const withheld = (data?.withheld || []).map(name)
  const noteParts = [
    unread.length ? `${tr('Nie czytam jeszcze plików sesji:')} ${unread.join(', ')}.` : '',
    withheld.length ? `${tr('Bez zgody nie czytam plików:')} ${withheld.join(', ')}.` : ''
  ]
    .filter(Boolean)
    .join(' ')
  const note = noteParts ? `${noteParts} ` : ''

  const open = (s: HistorySession | undefined) => {
    if (!s || busy || !s.exists) return
    remember()
    if (target === 'chat' && canOpenInChat(s)) {
      const chats = useChats.getState()
      const id = chats.open({
        agent: s.agent,
        cwd: s.cwd,
        projectId: projects.find((p) => p.path === s.project)?.id,
        title: importTitle(name(s.agent), s.id),
        sessionId: s.id,
        allowEdits: false,
        dock: true
      })
      chats.patch(id, { messages: [{ role: 'tool', text: importNote(s) }] })
      useChats.setState({ focusId: id })
      useApp.getState().toast('ok', tr('Otwarto sesję w czacie. Następna wiadomość ją kontynuuje.'))
      if (useApp.getState().settings?.historyTranscript)
        void attempt(async () => {
          const earlier = await api.historyTranscript(s.agent, s.id)
          if (!earlier.length) return
          const later =
            useChats
              .getState()
              .chats.find((c) => c.id === id)
              ?.messages.slice(1) ?? []
          chats.patch(id, { messages: [{ role: 'tool', text: importNote(s, earlier.length) }, ...earlier, ...later] })
        })
      onClose()
      return
    }
    setBusy(true)
    void attempt(async () => {
      try {
        const t = s.resume
          ? await api.historyResume(s.agent, s.id)
          : await api.termCreate({
              kind: s.agent,
              cwd: s.cwd,
              projectId: projects.find((p) => p.path === s.project)?.id
            })
        await useApp.getState().refreshTerminals()
        useApp.getState().set({ view: 'agents', focusTerminal: t.id })
        onClose()
      } finally {
        setBusy(false)
      }
    })
  }

  const searchMessages = (on: boolean) => {
    messages.setOn(on)
    setActive(0)
  }
  const searchNote = messageSearchNote(messages)
  const marked = shown[active]
  const markedId = marked ? `${listId}-${marked.key}` : undefined
  const empty = !loading && !failed && !shown.length && messages.state !== 'searching'

  useEffect(() => {
    if (markedId) list.current?.querySelector(`[id="${CSS.escape(markedId)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [markedId])

  return (
    <Modal wide title="Historia sesji" onClose={onClose}>
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="row grow" style={{ position: 'relative', minWidth: 220 }}>
          <Search size={14} style={{ position: 'absolute', insetInlineStart: 9, color: 'var(--muted)' }} />
          <input
            ref={box}
            style={{ width: '100%', paddingInlineStart: 28 }}
            value={query}
            maxLength={SEARCH_QUERY_MAX}
            placeholder="Szukaj w pierwszej linii, folderze, gałęzi albo agencie…"
            aria-label="Szukaj w historii sesji"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={markedId}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((a) => Math.min(a + 1, shown.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((a) => Math.max(a - 1, 0))
              } else if (e.key === 'Home' && e.ctrlKey) {
                e.preventDefault()
                setActive(0)
              } else if (e.key === 'End' && e.ctrlKey) {
                e.preventDefault()
                setActive(Math.max(0, shown.length - 1))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                open(marked)
              }
            }}
          />
        </div>
        <ToggleButton variant="outline" size="sm" isSelected={messages.on} onChange={searchMessages}>
          Szukaj w wiadomościach
        </ToggleButton>
        <div className="row" style={{ gap: 6 }}>
          <span className="muted" style={{ fontSize: 11.5 }} aria-hidden="true">
            Agent:
          </span>
          <Choice
            label="Filtr agenta"
            value={agent}
            onChange={(value) => {
              setAgent(value)
              setActive(0)
            }}
            options={[{ value: 'all', label: 'Wszyscy' }, ...present.map((id) => ({ value: id, label: name(id) }))]}
          />
        </div>
        <Segmented
          label="Otwórz w"
          size="sm"
          value={target}
          onChange={(next) => {
            setTarget(next)
            try {
              localStorage.setItem(TARGET_KEY, next)
            } catch {}
          }}
          options={[
            { value: 'terminal' as const, label: 'Terminal' },
            { value: 'chat' as const, label: 'Czat' }
          ]}
        />
        <Segmented
          label="Zakres"
          size="sm"
          value={scope}
          onChange={(next) => {
            setScope(next)
            setActive(0)
          }}
          options={[
            ...(current ? [{ value: 'project' as const, label: <span title={current.path}>Ten projekt</span> }] : []),
            { value: 'all' as const, label: 'Wszystkie projekty' }
          ]}
        />
        <Button variant="outline" size="sm" onPress={refresh} isDisabled={loading}>
          <RefreshCw /> Odśwież
        </Button>
      </div>

      {recent.length && !query.trim() ? (
        <div className="row wrap" style={{ gap: 6, marginTop: 8 }} role="group" aria-label="Ostatnie wyszukiwania">
          <span className="muted" style={{ fontSize: 11.5 }}>
            Ostatnie wyszukiwania:
          </span>
          {recent.map((item) => (
            <Button
              key={item}
              size="sm"
              variant="outline"
              onPress={() => {
                setQuery(item)
                setActive(0)
              }}
            >
              {item}
            </Button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            onPress={() => {
              setRecent([])
              saveRecent([])
            }}
          >
            Wyczyść ostatnie wyszukiwania
          </Button>
        </div>
      ) : null}

      <div className="muted" style={{ fontSize: 11.5, margin: '8px 0' }} aria-live="polite">
        {loading
          ? 'Czytam pliki sesji agentów…'
          : failed
            ? ''
            : `${plural(shown.length, 'sesja', 'sesje', 'sesji')} · ↑ ↓ wybór, Enter wznawia, Esc zamyka`}
        {searchNote && !loading && !failed ? <div>{searchNote}</div> : null}
      </div>

      {failed && (
        <div className="card" role="alert" style={{ padding: 12 }}>
          Nie udało się odczytać plików sesji agentów.
        </div>
      )}
      {empty && (
        <div className="muted" style={{ padding: '18px 4px' }}>
          {data?.sessions.length
            ? 'Nic nie pasuje do filtrów.'
            : 'Nie znaleziono jeszcze żadnej sesji w plikach agentów z ostatnich 90 dni.'}
          {!messages.on && data?.sessions.length && searchTerms(query).length ? (
            <div style={{ marginTop: 8 }}>
              <Button
                size="sm"
                variant="outline"
                onPress={() => {
                  searchMessages(true)
                  box.current?.focus()
                }}
              >
                Szukaj w wiadomościach
              </Button>
            </div>
          ) : null}
        </div>
      )}

      <div
        ref={list}
        id={listId}
        role="listbox"
        aria-label="Sesje"
        style={{ display: 'grid', gap: 4, maxHeight: '52vh', overflow: 'auto' }}
      >
        {shown.map((s, i) => {
          const total = sumTokens(s)
          const match = matches.get(s.key)
          return (
            <div
              key={s.key}
              id={`${listId}-${s.key}`}
              role="option"
              aria-selected={i === active}
              aria-disabled={!s.exists}
              className={`list-item ${i === active ? 'active' : ''}`}
              style={{
                alignItems: 'flex-start',
                gap: 10,
                opacity: s.exists ? 1 : 0.6,
                cursor: s.exists ? 'pointer' : 'default'
              }}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => active !== i && setActive(i)}
              onClick={() => open(s)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  open(s)
                }
              }}
            >
              <AgentAvatar id={s.agent} size={22} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="ellipsis" style={{ fontWeight: 500 }}>
                  {s.title || <span className="muted">{tr('Bez pierwszej linii w pliku agenta')}</span>}
                </div>
                <div className="muted row wrap" style={{ fontSize: 11.5, gap: 10 }}>
                  <span>{name(s.agent)}</span>
                  {s.projectName && (
                    <span className="row" style={{ gap: 4 }} title={s.cwd}>
                      <FolderOpen size={11} /> {s.projectName}
                    </span>
                  )}
                  {s.branch && (
                    <span className="row" style={{ gap: 4 }}>
                      <GitBranch size={11} /> {s.branch}
                    </span>
                  )}
                  <span>{span(s)}</span>
                  {total !== undefined && (
                    <span title="Tokeny z ostatnich 14 dni: wejście, wyjście i cache">
                      {tokens(total)} {tr('tokenów')}
                    </span>
                  )}
                </div>
                {match && <MessageSnippet match={match} />}
                {!s.exists && (
                  <div style={{ fontSize: 11.5, color: 'var(--warn, #b45309)' }}>
                    {s.cwd ? 'Folderu tej sesji już nie ma.' : 'Plik sesji nie podaje folderu.'}
                  </div>
                )}
                {s.exists && !s.resume && (
                  <div className="muted" style={{ fontSize: 11.5 }}>
                    Ten agent nie ma polecenia wznowienia — Enter otworzy nową sesję w tym folderze.
                  </div>
                )}
              </div>
              <span className="badge">
                {s.exists
                  ? target === 'chat' && canOpenInChat(s)
                    ? 'Wznów w czacie'
                    : s.resume
                      ? 'Wznów'
                      : 'Nowa sesja'
                  : '—'}
              </span>
            </div>
          )
        })}
      </div>

      {data && (note || data.truncated) && (
        <p className="muted" style={{ fontSize: 11.5, marginTop: 10 }}>
          {note}
          {data.truncated && tr('Lista pokazuje najnowsze 500 sesji.')}
        </p>
      )}
      <p className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>
        <History size={11} /> Skribly tylko czyta pliki sesji agentów, nic w nich nie zapisuje. Pierwsza linia i
        fragmenty znalezionych wiadomości są widoczne tylko tutaj i w widoku Praca agentów.
      </p>
    </Modal>
  )
}
