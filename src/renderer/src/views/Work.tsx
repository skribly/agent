/*
 * The Agent work view: what the agents did on one day, in one place, read from their own session files.
 *
 * - The day: what waits for the person, what works, what failed or was cut short and what finished, with the messages,
 *   changed files, commits, working time, tokens and cost of that day. The arrows and "Dzisiaj" change the day, and the
 *   summary can be copied as Markdown.
 * - A session opens beside the list: its messages, changed files, permissions and commits on one timeline
 *   (components/work/Timeline.tsx).
 * - Two sessions marked "Porównaj" stand side by side instead (components/work/Compare.tsx). The marks stay when the day
 *   changes, so sessions of two days can be compared.
 * - Whether a session works or waits now comes from the open panes and chats; the rest comes from its file. Nothing is
 *   read on a timer: the day is read when the view opens, when the day changes and on refresh.
 */
import {
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  FileText,
  GitCommitHorizontal,
  History,
  RefreshCw
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { dayRange, WORK_STATES, type WorkDay, type WorkSession, type WorkState } from '@shared/agent-work'
import { localDay } from '@shared/usage'
import { AgentAvatar, AGENT_NAMES, Empty, Spinner } from '../components/ui'
import { WorkCompare } from '../components/work/Compare'
import {
  dayMarkdown,
  dayTotals,
  shiftDay,
  STATE_BADGE,
  stateLabel,
  useLiveStates,
  workTime
} from '../components/work/day'
import { WorkCost, WorkTokens } from '../components/work/parts'
import { WorkTimeline } from '../components/work/Timeline'
import { currentLocale, tr } from '../i18n/current'
import { api } from '../lib/api'
import { count, plural } from '../lib/format'
import { useApp } from '../store/app'
import { Button, IconButton } from '@skribly/ui/actions'
import { Checkbox } from '@skribly/ui/forms'
import { Segmented } from '@skribly/ui/navigation'

type Load = { day: string; data?: WorkDay; error?: string }

const dayTitle = (day: string): string => {
  const date = new Date(dayRange(day)?.[0] ?? Date.now())
  return date.toLocaleDateString(currentLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

const GROUP_TITLE: Record<WorkState, string> = {
  waiting: 'Czeka na Ciebie',
  running: 'Trwa teraz',
  failed: 'Skończone błędem',
  stopped: 'Przerwane w trakcie',
  finished: 'Zakończone'
}

function Totals({ sessions }: { sessions: WorkSession[] }) {
  const totals = dayTotals(sessions)
  return (
    <div className="work-totals">
      <span>{plural(sessions.length, 'sesja', 'sesje', 'sesji')}</span>
      <span>{plural(totals.prompts, 'wiadomość', 'wiadomości', 'wiadomości')}</span>
      <span>{plural(totals.files, 'zmieniony plik', 'zmienione pliki', 'zmienionych plików')}</span>
      <span>{plural(totals.commits, 'commit', 'commity', 'commitów')}</span>
      <span>{tr('Czas pracy agentów: {0}').replace('{0}', workTime(totals.activeMs))}</span>
      <WorkTokens rows={totals.usage} />
      <WorkCost rows={totals.usage} />
    </div>
  )
}

function Row({
  session,
  state,
  open,
  marked,
  onOpen,
  onMark
}: {
  session: WorkSession
  state: WorkState
  open: boolean
  marked: boolean
  onOpen: () => void
  onMark: (on: boolean) => void
}) {
  const title = session.title || tr('Bez pierwszej linii w pliku agenta')
  return (
    <li className={`work-row${open ? ' open' : ''}`}>
      <button type="button" className="work-open" aria-current={open || undefined} onClick={onOpen}>
        <AgentAvatar id={session.agent} size={22} />
        <span className="work-row-text">
          <span className="work-title">{title}</span>
          <span className="work-meta">
            <span>{AGENT_NAMES[session.agent] ?? session.agent}</span>
            {session.projectName && <span>{session.projectName}</span>}
            {session.activeMs > 0 && <span>{workTime(session.activeMs)}</span>}
            {session.files.length > 0 && (
              <span className="work-count">
                <FileText size={12} aria-hidden="true" />
                {plural(session.files.length, 'plik', 'pliki', 'plików')}
              </span>
            )}
            {session.commits > 0 && (
              <span className="work-count">
                <GitCommitHorizontal size={12} aria-hidden="true" />
                {plural(session.commits, 'commit', 'commity', 'commitów')}
              </span>
            )}
          </span>
        </span>
        {state !== 'finished' && <span className={`badge ${STATE_BADGE[state]}`}>{stateLabel(state)}</span>}
      </button>
      <Checkbox isSelected={marked} onChange={onMark} aria-label={`Porównaj: ${title}`}>
        Porównaj
      </Checkbox>
    </li>
  )
}

export default function Work() {
  const [today, setToday] = useState(() => localDay(Date.now()))
  const [day, setDay] = useState(today)
  const [load, setLoad] = useState<Load>()
  const [openSession, setOpenSession] = useState<WorkSession>()
  const [marked, setMarked] = useState<WorkSession[]>([])
  const project = useApp((s) => s.projects.find((p) => p.id === s.projectId))
  const [scope, setScope] = useState<'project' | 'all'>('all')
  const live = useLiveStates()
  const detail = useRef<HTMLElement>(null)
  const latest = useRef(0)
  const busy = load?.day !== day || (!load.data && !load.error)

  const read = useCallback(async (of: string) => {
    const mine = ++latest.current
    const result = await api.workDay(of).then(
      (data): Load => ({ day: of, data }),
      (error: Error): Load => ({ day: of, error: error.message })
    )
    if (mine !== latest.current) return
    setLoad(result)
    setToday(localDay(Date.now()))
  }, [])
  useEffect(() => void read(day), [day, read])

  const data = load?.day === day ? load.data : undefined
  const root = scope === 'project' ? project?.path : undefined
  const sessions = useMemo(() => (data?.sessions ?? []).filter((s) => !root || s.project === root), [data, root])
  const groups = useMemo(
    () =>
      WORK_STATES.map((state) => ({ state, sessions: sessions.filter((s) => live(s) === state) })).filter(
        (g) => g.sessions.length
      ),
    [sessions, live]
  )
  const withheld = (data?.withheld ?? []).map((id) => AGENT_NAMES[id] ?? id)
  const compared = marked.length === 2 ? ([marked[0], marked[1]] as const) : undefined

  const show = () =>
    requestAnimationFrame(() => {
      const box = detail.current
      const view = box?.closest('.view')
      if (!box || !view) return
      box.scrollTop = 0
      box.focus({ preventScroll: true })
      const below = box.getBoundingClientRect().top - view.getBoundingClientRect().top
      if (below < 0 || below > view.clientHeight / 2) view.scrollTop += below - 16
    })
  const mark = (session: WorkSession, on: boolean) => {
    const rest = marked.filter((s) => s.key !== session.key)
    const next = on ? [...rest.slice(-1), session] : rest
    setMarked(next)
    if (next.length === 2) show()
  }
  const refresh = () => {
    setLoad(undefined)
    void read(day)
  }
  const copy = () =>
    void navigator.clipboard.writeText(dayMarkdown(dayTitle(day), groups, GROUP_TITLE)).then(
      () => useApp.getState().toast('ok', 'Skopiowano podsumowanie dnia.'),
      () => useApp.getState().toast('error', 'Nie udało się skopiować.')
    )

  return (
    <div className="view work-view">
      <div className="view-head">
        <div className="titles">
          <h1>Praca agentów</h1>
          <p>Co zrobili agenci danego dnia: wiadomości, zmienione pliki, zgody i commity z ich plików sesji.</p>
        </div>
        <div className="toolbar">
          {project && (
            <Segmented
              label="Zakres"
              size="sm"
              value={scope}
              onChange={setScope}
              options={[
                { value: 'project' as const, label: 'Ten projekt' },
                { value: 'all' as const, label: 'Wszystkie projekty' }
              ]}
            />
          )}
          <Button variant="outline" size="sm" onPress={copy} isDisabled={!sessions.length}>
            <ClipboardCopy /> Kopiuj podsumowanie
          </Button>
          <Button variant="outline" size="sm" onPress={refresh} isDisabled={busy}>
            <RefreshCw /> Odśwież
          </Button>
        </div>
      </div>

      <div className="work-date">
        <IconButton label="Poprzedni dzień" variant="outline" size="sm" onPress={() => setDay(shiftDay(day, -1))}>
          <ChevronLeft />
        </IconButton>
        <h2 aria-live="polite">{dayTitle(day)}</h2>
        <IconButton
          label="Następny dzień"
          variant="outline"
          size="sm"
          isDisabled={day >= today}
          onPress={() => setDay(shiftDay(day, 1))}
        >
          <ChevronRight />
        </IconButton>
        {day !== today && (
          <Button variant="ghost" size="sm" onPress={() => setDay(today)}>
            Dzisiaj
          </Button>
        )}
      </div>

      {load?.day === day && load.error && (
        <div className="card" role="alert">
          {load.error}
        </div>
      )}
      {busy && (
        <p className="row muted" style={{ gap: 8 }}>
          <Spinner /> Czytam pliki sesji agentów…
        </p>
      )}
      {data && sessions.length > 0 && <Totals sessions={sessions} />}
      {data && !sessions.length && !compared && !openSession && (
        <Empty
          icon={<History />}
          title="Tego dnia nie ma pracy agentów"
          text="Widok czyta pliki sesji Claude Code, Codexa i Copilot CLI z ostatnich 90 dni."
        />
      )}

      <div className="work-grid">
        {data && !sessions.length && (compared || openSession) && (
          <p className="work-list muted">Tego dnia nie ma pracy agentów</p>
        )}
        {groups.length > 0 && (
          <div className="work-list">
            {marked.length === 1 && (
              <output className="small muted">Zaznacz jeszcze jedną sesję, żeby zobaczyć obie obok siebie.</output>
            )}
            {groups.map((g) => (
              <section key={g.state} aria-label={tr(GROUP_TITLE[g.state])}>
                <h3>
                  {tr(GROUP_TITLE[g.state])} <span className="muted">{count(g.sessions.length)}</span>
                </h3>
                <ul>
                  {g.sessions.map((s) => (
                    <Row
                      key={s.key}
                      session={s}
                      state={g.state}
                      open={!compared && openSession?.key === s.key}
                      marked={marked.some((m) => m.key === s.key)}
                      onOpen={() => {
                        if (compared) setMarked([])
                        setOpenSession(s)
                        show()
                      }}
                      onMark={(on) => mark(s, on)}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
        {(compared || openSession) && (
          <section
            className="card work-detail"
            ref={detail}
            tabIndex={-1}
            aria-label={compared ? 'Porównanie sesji' : 'Oś czasu sesji'}
          >
            {compared ? (
              <WorkCompare
                key={compared.map((s) => s.key).join()}
                pair={compared}
                live={live}
                onClose={() => setMarked([])}
              />
            ) : (
              openSession && (
                <WorkTimeline
                  key={openSession.key}
                  session={openSession}
                  live={live}
                  onClose={() => setOpenSession(undefined)}
                />
              )
            )}
          </section>
        )}
        {!compared && !openSession && groups.length > 0 && (
          <p className="work-hint muted">
            Wybierz sesję, żeby zobaczyć jej oś czasu, albo zaznacz dwie, żeby je porównać.
          </p>
        )}
      </div>

      {data && (data.unread > 0 || withheld.length > 0) && (
        <p className="small muted">
          {data.unread > 0 &&
            `${plural(data.unread, 'Pominięto sesję', 'Pominięto sesje', 'Pominięto sesji')}. ${tr('Pliki tego dnia są za duże, żeby przeczytać je wszystkie.')} `}
          {withheld.length > 0 && `${tr('Bez zgody nie czytam plików:')} ${withheld.join(', ')}.`}
        </p>
      )}
    </div>
  )
}
