/*
 * One session of the Agent work view: what it was, and its messages, changed files, permissions and commits on one
 * timeline from the first to the last, with a filter per kind and a text filter.
 *
 * - Changes of one file between two other events are one line with a number of times (stackFiles).
 * - A file inside a project of the app opens in the Code view. A session that is open now has a button to its pane, and
 *   one that is not can be resumed in a terminal, when its agent can do that.
 * - A long session shows its first PAGE lines and adds more on a button, so opening it stays quick.
 */
import {
  ArrowRight,
  FileText,
  GitCommitHorizontal,
  MessageSquare,
  Play,
  ShieldCheck,
  ShieldX,
  X,
  type LucideIcon
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { stackFiles, WORK_KINDS, type WorkEvent, type WorkKind, type WorkSession } from '@shared/session-work'
import { localDay } from '@shared/usage'
import { tr } from '../../i18n/current'
import { api } from '../../lib/api'
import { clock, count, dateTime, plural, shortDay } from '../../lib/format'
import { attempt, useApp } from '../../store/app'
import { useCode } from '../code/store'
import { AgentAvatar, AGENT_NAMES, Markdown, Spinner } from '../ui'
import { eventText, fileInProject, STATE_BADGE, stateLabel, workTime, type LiveState } from './day'
import { useWorkDetail, WorkCost, WorkTokens } from './parts'
import { Button, IconButton, ToggleButton } from '@skribly/ui/actions'
import { SearchField } from '@skribly/ui/forms'

const PAGE = 200

const KIND_LABEL: Record<WorkKind, string> = {
  prompt: 'Wiadomości',
  file: 'Pliki',
  approval: 'Zgody',
  commit: 'Commity'
}

const iconOf = (event: WorkEvent): LucideIcon => {
  if (event.kind === 'prompt') return MessageSquare
  if (event.kind === 'file') return FileText
  if (event.kind === 'commit') return GitCommitHorizontal
  return event.given ? ShieldCheck : ShieldX
}

const eventKey = (event: WorkEvent): string => `${event.kind} ${event.at} ${eventText(event)}`

const CHANGE = { added: 'nowy', modified: 'zmieniony', deleted: 'usunięty' } as const

function EventBody({ event, open }: { event: WorkEvent; open: (path: string) => (() => void) | undefined }) {
  if (event.kind === 'prompt') return <p className="work-prompt">{event.text}</p>
  if (event.kind === 'commit')
    return (
      <p>
        <code translate="no">{event.hash.slice(0, 7)}</code> <span translate="no">{event.subject}</span>
      </p>
    )
  if (event.kind === 'approval')
    return (
      <p>
        <b>{event.given ? 'Zgoda' : event.rule ? 'Odmowa z ustawień' : 'Odmowa'}</b>{' '}
        <span translate="no">{event.tool}</span>
        {event.detail && (
          <code className="work-detail-text" translate="no">
            {event.detail}
          </code>
        )}
      </p>
    )
  const onOpen = event.change === 'deleted' ? undefined : open(event.path)
  return (
    <p>
      {onOpen ? (
        <button type="button" className="work-file" onClick={onOpen} translate="no">
          {event.path}
        </button>
      ) : (
        <span className="work-file" translate="no">
          {event.path}
        </span>
      )}
      <span className="work-meta">
        <span>{CHANGE[event.change]}</span>
        {event.plus !== undefined && (
          <span>
            <span aria-hidden="true">
              <span className="plus">+{count(event.plus)}</span>{' '}
              <span className="minus">−{count(event.minus ?? 0)}</span>
            </span>
            <span className="sr-only">
              {tr('dodane linie: {0}').replace('{0}', count(event.plus))},{' '}
              {tr('usunięte linie: {0}').replace('{0}', count(event.minus ?? 0))}
            </span>
          </span>
        )}
        {event.times && <span>{plural(event.times, 'zmiana', 'zmiany', 'zmian')}</span>}
      </span>
    </p>
  )
}

function Actions({ session }: { session: WorkSession }) {
  const pane = useApp((s) => s.terminals.find((t) => t.agentSession === session.id && !t.hidden))
  const [busy, setBusy] = useState(false)
  if (pane)
    return (
      <Button
        variant="outline"
        size="sm"
        onPress={() => useApp.getState().set({ view: 'agents', focusTerminal: pane.id })}
      >
        <ArrowRight /> Przejdź do panelu
      </Button>
    )
  if (!session.resume || !session.exists) return null
  const resume = () => {
    setBusy(true)
    void attempt(async () => {
      try {
        const terminal = await api.historyResume(session.agent, session.id)
        await useApp.getState().refreshTerminals()
        useApp.getState().set({ view: 'agents', focusTerminal: terminal.id })
      } finally {
        setBusy(false)
      }
    })
  }
  return (
    <Button variant="outline" size="sm" onPress={resume} isDisabled={busy}>
      <Play /> Wznów w terminalu
    </Button>
  )
}

export function WorkTimeline({
  session: listed,
  live,
  onClose
}: {
  session: WorkSession
  live: LiveState
  onClose: () => void
}) {
  const { detail, error } = useWorkDetail(listed)
  const session = detail?.session ?? listed
  const [off, setOff] = useState<ReadonlySet<WorkKind>>(new Set())
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const projects = useApp((s) => s.projects)
  const stacked = useMemo(() => stackFiles(detail?.events ?? []), [detail])
  const found = useMemo(() => {
    const words = query.trim().toLocaleLowerCase()
    return stacked.filter((e) => !off.has(e.kind) && (!words || eventText(e).toLocaleLowerCase().includes(words)))
  }, [stacked, off, query])
  const state = live(session)

  const opener = (path: string) => {
    const place = fileInProject(session.cwd, path, projects)
    if (!place) return undefined
    return () => {
      const code = useCode.getState()
      useApp.getState().setProject(place.projectId)
      code.load(place.projectId)
      code.openFile(place.path)
      useApp.getState().setView('code')
    }
  }
  const toggle = (kind: WorkKind) => {
    const next = new Set(off)
    if (!next.delete(kind)) next.add(kind)
    setOff(next)
    setLimit(PAGE)
  }

  return (
    <>
      <div className="work-detail-head">
        <AgentAvatar id={session.agent} size={26} />
        <div className="work-row-text">
          <h2>{session.title || 'Bez pierwszej linii w pliku agenta'}</h2>
          <p className="work-meta">
            <span className={`badge ${STATE_BADGE[state]}`}>{stateLabel(state)}</span>
            <span>{AGENT_NAMES[session.agent] ?? session.agent}</span>
            {session.projectName && <span translate="no">{session.projectName}</span>}
            {session.branch && <span translate="no">{session.branch}</span>}
            <span>
              {dateTime(new Date(session.startedAt))} – {dateTime(new Date(session.endedAt))}
            </span>
            {session.activeMs > 0 && <span>{tr('Czas pracy: {0}').replace('{0}', workTime(session.activeMs))}</span>}
            <WorkTokens rows={session.usage} />
            <WorkCost rows={session.usage} />
          </p>
        </div>
        <IconButton label="Zamknij oś czasu" variant="ghost" size="sm" onPress={onClose}>
          <X />
        </IconButton>
      </div>
      <div className="toolbar work-tools">
        <Actions session={session} />
        {WORK_KINDS.map((kind) => (
          <ToggleButton
            key={kind}
            variant="outline"
            size="sm"
            isSelected={!off.has(kind)}
            onChange={() => toggle(kind)}
          >
            {KIND_LABEL[kind]} {detail && count(stacked.filter((e) => e.kind === kind).length)}
          </ToggleButton>
        ))}
        <SearchField
          aria-label="Szukaj na osi czasu"
          placeholder="Szukaj na osi czasu…"
          value={query}
          onChange={(text) => {
            setQuery(text)
            setLimit(PAGE)
          }}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      {!detail && !error && (
        <p className="row muted" style={{ gap: 8 }}>
          <Spinner /> Czytam plik sesji…
        </p>
      )}
      {detail?.cut && <p className="small muted">Plik tej sesji jest bardzo duży, więc widać tylko jego koniec.</p>}
      {detail && !found.length && (
        <output className="muted">
          {stacked.length ? 'Nic nie pasuje do filtrów.' : 'Ta sesja nie ma jeszcze żadnych zdarzeń.'}
        </output>
      )}
      <ol className="work-events" aria-label="Zdarzenia sesji">
        {found.slice(0, limit).map((event, i) => {
          const Icon = iconOf(event)
          const date = localDay(event.at)
          const newDay = i > 0 ? localDay(found[i - 1].at) !== date : date !== localDay(session.endedAt)
          return (
            <li key={eventKey(event)} className={`work-event ${event.kind}`}>
              <time dateTime={new Date(event.at).toISOString()}>
                {newDay && <span className="work-event-day">{shortDay(date)}</span>}
                {clock(new Date(event.at))}
              </time>
              <span className="work-event-icon">
                <Icon size={14} aria-hidden="true" />
              </span>
              <EventBody event={event} open={opener} />
            </li>
          )
        })}
      </ol>
      {found.length > limit && (
        <Button variant="outline" size="sm" onPress={() => setLimit(limit + PAGE)}>
          Pokaż więcej ({count(found.length - limit)})
        </Button>
      )}
      {detail?.answer && (
        <section aria-label="Ostatnia odpowiedź" className="work-answer">
          <h3>Ostatnia odpowiedź</h3>
          <Markdown text={detail.answer} />
        </section>
      )}
    </>
  )
}
