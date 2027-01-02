/*
 * The list of the agents' own chats in the agent panel: the projects and chats that Claude Code, Codex and Copilot CLI
 * keep on this computer, and the chats of Claude Code on the web that the person added (CloudChats.tsx).
 *
 * - It takes the place of the conversation until a chat is chosen or the person goes back. The list is read when it opens
 *   and on refresh, never on a timer.
 * - Chats stand under their project, the open project first. That group is open, the others open with a click, and a search
 *   opens every group with a hit. A group shows GROUP_SIZE chats and the rest on request.
 * - A chat that is open in Claude Code right now is marked; the mark comes later than the list, because the command that
 *   knows it takes a moment.
 * - An agent without consent for its history files is named with a button that gives it, and so is the setting that shows
 *   earlier messages. Both stay in Settings as well.
 * - Cursor has no way to list its chats for other programs, so its own list opens in a terminal.
 */
import { ArrowLeft, ChevronRight, RefreshCw, Search, SquareTerminal } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useMemo, useState } from 'react'
import { Button, IconButton } from '@skribly/ui/actions'
import { Segmented } from '@skribly/ui/navigation'
import { chatLabel, groupChats, type ChatGroup } from '@shared/agent-chats'
import { filterSessions } from '@shared/history'
import { canOpenInChat } from '@shared/history-import'
import type { AgentId, ClaudeLive, ClaudeLiveStatus, HistoryResult, HistorySession } from '@shared/types'
import { tr } from '../i18n/current'
import { api } from '../lib/api'
import { ago } from '../lib/format'
import { openAgentChat } from '../store/agent-chats'
import { attempt, useApp } from '../store/app'
import { CloudChats, openPicker } from './CloudChats'
import { AgentAvatar, AGENT_NAMES, Spinner } from './ui'

const GROUP_SIZE = 8

const liveLabel = (status: ClaudeLiveStatus): string =>
  status === 'busy'
    ? tr('pracuje w Claude Code')
    : status === 'waiting'
      ? tr('czeka na Ciebie w Claude Code')
      : tr('otwarty w Claude Code')

function ChatRow({ s, live, onOpen }: { s: HistorySession; live: ClaudeLive; onOpen: (s: HistorySession) => void }) {
  const status = s.agent === 'claude' ? live[s.id] : undefined
  const usable = canOpenInChat(s)
  return (
    <li>
      <button type="button" className="agent-chat" disabled={!usable} title={s.cwd} onClick={() => onOpen(s)}>
        <AgentAvatar id={s.agent} size={18} />
        <span className="grow">
          <span className="agent-chat-title" translate="no" dir="auto">
            {chatLabel(s) || `${AGENT_NAMES[s.agent]} · ${s.id.slice(0, 8)}`}
          </span>
          <span className="agent-chat-meta">
            <span>{ago(new Date(s.endedAt).toISOString())}</span>
            {s.branch && (
              <span className="ellipsis" translate="no">
                {s.branch}
              </span>
            )}
            {!usable && <span>folderu już nie ma</span>}
            {status && <span className="agent-chat-live">{liveLabel(status)}</span>}
          </span>
        </span>
      </button>
    </li>
  )
}

function Group({
  group,
  forced,
  live,
  onOpen
}: {
  group: ChatGroup
  forced: boolean
  live: ClaudeLive
  onOpen: (s: HistorySession) => void
}) {
  const [toggled, setToggled] = useState<boolean>()
  const [all, setAll] = useState(false)
  const id = useId()
  const open = toggled ?? (forced || group.current)
  const shown = all ? group.sessions : group.sessions.slice(0, GROUP_SIZE)
  return (
    <section>
      <h3>
        <button
          type="button"
          className="agent-chats-group"
          aria-expanded={open}
          aria-controls={id}
          title={group.path}
          onClick={() => setToggled(!open)}
        >
          <ChevronRight size={14} />
          <span className="grow ellipsis" translate="no">
            {group.name || tr('Bez folderu')}
          </span>
          <span className="muted">{group.sessions.length}</span>
        </button>
      </h3>
      <ul id={id} hidden={!open}>
        {open && shown.map((s) => <ChatRow key={s.key} s={s} live={live} onOpen={onOpen} />)}
        {open && shown.length < group.sessions.length && (
          <li>
            <Button size="sm" variant="ghost" onPress={() => setAll(true)}>
              {tr('Pokaż wszystkie: {0}').replace('{0}', String(group.sessions.length))}
            </Button>
          </li>
        )}
      </ul>
    </section>
  )
}

function LocalChats({ onOpened }: { onOpened: () => void }) {
  const { projects, projectId, settings, saveSettings, agents } = useApp()
  const [data, setData] = useState<HistoryResult>()
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [live, setLive] = useState<ClaudeLive>({})
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const project = projects.find((p) => p.id === projectId)

  const read = () => {
    void api
      .claudeLive()
      .then(setLive)
      .catch(() => undefined)
    return api
      .historyList()
      .then(setData)
      .catch(() => setFailed(true))
      .finally(() => setLoading(false))
  }
  const refresh = () => {
    setLoading(true)
    setFailed(false)
    void read()
  }
  const readOnOpen = useEffectEvent(() => void read())
  useEffect(() => readOnOpen(), [])

  const groups = useMemo(() => {
    const found = filterSessions(data?.sessions ?? [], { query, agent: 'all', project: '' }, (id) => AGENT_NAMES[id])
    return groupChats(found, project?.path)
  }, [data, query, project?.path])

  const allow = (id: AgentId) =>
    void attempt(async () => {
      await saveSettings({ historyConsent: { ...settings?.historyConsent, [id]: true } })
      refresh()
    })
  const open = (s: HistorySession) => {
    if (busy) return
    setBusy(true)
    void attempt(async () => {
      try {
        await openAgentChat(s, AGENT_NAMES[s.agent], s.agent === 'claude' ? live[s.id] : undefined)
        onOpened()
      } finally {
        setBusy(false)
      }
    })
  }
  const withheld = (data?.withheld ?? []).filter((id) => agents.some((a) => a.id === id && a.installed))
  const cursor = agents.some((a) => a.id === 'cursor' && a.installed)

  return (
    <>
      <div className="row agent-chats-search">
        <Search size={14} aria-hidden="true" />
        <input
          className="sk-input grow"
          value={query}
          placeholder="Szukaj czatu albo projektu…"
          aria-label="Szukaj czatu albo projektu"
          onChange={(e) => setQuery(e.target.value)}
        />
        <IconButton label="Odśwież listę czatów" size="sm" isDisabled={loading} onPress={refresh}>
          <RefreshCw size={14} />
        </IconButton>
      </div>
      <div className="agent-chats-list" aria-busy={loading}>
        {withheld.map((id) => (
          <div key={id} className="agent-chats-note">
            <span>
              {tr('Nie masz tu czatów z {0}, bo aplikacja nie ma zgody na czytanie ich plików.').replace(
                '{0}',
                AGENT_NAMES[id]
              )}
            </span>
            <Button size="sm" variant="outline" onPress={() => allow(id)}>
              {tr('Zezwól: {0}').replace('{0}', AGENT_NAMES[id])}
            </Button>
          </div>
        ))}
        {data?.sessions.length && settings && !settings.historyTranscript ? (
          <div className="agent-chats-note">
            <span>Czat otworzy się bez wcześniejszych wiadomości, bo ich czytanie jest wyłączone.</span>
            <Button
              size="sm"
              variant="outline"
              onPress={() => void attempt(() => saveSettings({ historyTranscript: true }))}
            >
              Pokazuj wcześniejsze wiadomości
            </Button>
          </div>
        ) : null}
        {loading && !data && <Spinner />}
        {failed && <p role="alert">Nie udało się odczytać plików sesji agentów.</p>}
        {groups.map((g) => (
          <Group key={g.path} group={g} forced={Boolean(query.trim())} live={live} onOpen={open} />
        ))}
        {data && !loading && !groups.length && (
          <p className="muted">
            {data.sessions.length ? 'Nic nie pasuje do wyszukiwania.' : 'Nie ma tu jeszcze czatów z ostatnich 90 dni.'}
          </p>
        )}
        {cursor && (
          <div className="agent-chats-note">
            <span>Cursor nie udostępnia swoich czatów innym programom. Jego lista otworzy się w terminalu.</span>
            <Button size="sm" variant="outline" isDisabled={!project} onPress={() => openPicker('cursor', project?.id)}>
              <SquareTerminal /> Lista czatów Cursora
            </Button>
          </div>
        )}
      </div>
    </>
  )
}

export function AgentChats({ onClose }: { onClose: () => void }) {
  const [place, setPlace] = useState<'local' | 'cloud'>('local')
  return (
    <section className="agent-chats" aria-label="Czaty agentów">
      <div className="row agent-chats-head">
        <IconButton label="Wróć do rozmowy" size="sm" onPress={onClose}>
          <ArrowLeft size={14} />
        </IconButton>
        <Segmented
          label="Gdzie są czaty"
          size="sm"
          value={place}
          onChange={setPlace}
          options={[
            { value: 'local' as const, label: 'Na komputerze' },
            { value: 'cloud' as const, label: 'Zdalne' }
          ]}
        />
      </div>
      {place === 'local' ? <LocalChats onOpened={onClose} /> : <CloudChats />}
    </section>
  )
}
