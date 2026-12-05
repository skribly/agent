/*
 * The Resources view: for every pane of the app, the memory and processor share of its whole process tree (the agent,
 * its shells, test runners, dev servers, browsers) and the ports those processes listen on, next to the machine's free
 * memory and swap, with a warning in words when free memory is short. It reads every 3 seconds only while this view is
 * open and the window is visible (lib/visible-poll.ts); a hidden window or another view reads nothing.
 *
 * A pane's row is a button that opens its largest processes (Enter or Space; Escape closes and returns to the row;
 * the arrow keys, Home and End move between rows). Actions: jump to the pane in the Agents view, copy a process line,
 * and stop one process of the tree after a confirmation that names it. The main process checks again that the process
 * still belongs to that pane and runs the same command before it sends the signal. A number the system does not give
 * reads "no data", never zero.
 */

import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  Gauge,
  MemoryStick,
  RefreshCw,
  Square,
  TriangleAlert
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PaneUsage, ProcLine, ResourcesSnapshot } from '@shared/resources'
import type { AgentId } from '@shared/types'
import { AgentAvatar, Empty, Modal, Spinner } from '../components/ui'
import { CardGrid } from '../components/CardGrid'
import { tr } from '../i18n'
import { api } from '../lib/api'
import { numbersLocale, plural } from '../lib/format'
import { visiblePoll } from '../lib/visible-poll'
import { attempt, useApp } from '../store/app'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'

const EVERY_MS = 3000
const MB = 1024 * 1024
const GB = 1024 * MB

const fmt = (n: number, digits: number) => {
  try {
    return new Intl.NumberFormat(numbersLocale(), { maximumFractionDigits: digits }).format(n)
  } catch {
    return n.toFixed(digits)
  }
}
const bytes = (n: number) => (n >= GB ? `${fmt(n / GB, 1)} GB` : `${fmt(Math.round(n / MB), 0)} MB`)

function NoData() {
  return (
    <span className="muted" title="System nie podaje tej liczby">
      brak danych
    </span>
  )
}

const Mem = ({ value }: { value: number | null }) =>
  value === null ? <NoData /> : <span translate="no">{bytes(value)}</span>
const Share = ({ value }: { value: number | null }) =>
  value === null ? <NoData /> : <span translate="no">{fmt(value, 1)}%</span>

const jump = (id: string) => useApp.getState().set({ view: 'agents', focusTerminal: id })

const focusRow = (box: HTMLElement | null, id: string) =>
  requestAnimationFrame(() =>
    [...(box?.querySelectorAll<HTMLButtonElement>('[data-pane-row]') ?? [])]
      .find((b) => b.dataset.paneRow === id)
      ?.focus()
  )

function Meter({ used, total, label }: { used: number; total: number; label: string }) {
  const share = total ? Math.min(1, Math.max(0, used / total)) : 0
  return (
    <>
      <div
        aria-hidden="true"
        style={{ height: 6, borderRadius: 3, background: 'var(--hover)', overflow: 'hidden', marginTop: 8 }}
      >
        <div style={{ width: `${share * 100}%`, height: '100%', background: 'var(--fg)', opacity: 0.55 }} />
      </div>
      <div className="tiny muted" style={{ marginTop: 4 }}>
        {label}: {Math.round(share * 100)}%
      </div>
    </>
  )
}

function Summary({ snap }: { snap: ResourcesSnapshot }) {
  const { memory, total } = snap
  return (
    <CardGrid label={tr('Zasoby')} columns="fit" style={{ marginBottom: 14 }}>
      <div className="card">
        <div className="small muted">Panele aplikacji</div>
        <div style={{ fontSize: 20, fontWeight: 650, marginTop: 4 }}>
          <Mem value={total.rss} />
        </div>
        <div className="small muted">
          Procesor: <Share value={total.cpu} /> · {plural(total.count, 'proces', 'procesy', 'procesów')}
        </div>
      </div>
      <div className="card">
        <div className="small muted">Wolna pamięć</div>
        <div style={{ fontSize: 20, fontWeight: 650, marginTop: 4 }}>
          <Mem value={memory.available} />
        </div>
        <div className="small muted">
          Razem: <span translate="no">{bytes(memory.total)}</span>
        </div>
        {memory.available !== null && (
          <Meter used={memory.total - memory.available} total={memory.total} label="Zajęta pamięć" />
        )}
      </div>
      <div className="card">
        <div className="small muted">Swap</div>
        <div style={{ fontSize: 20, fontWeight: 650, marginTop: 4 }}>
          <Mem value={memory.swapUsed} />
        </div>
        <div className="small muted">
          {memory.swapTotal === null ? (
            <NoData />
          ) : (
            <>
              Razem: <span translate="no">{bytes(memory.swapTotal)}</span>
            </>
          )}
        </div>
        {memory.swapTotal !== null && memory.swapUsed !== null && memory.swapTotal > 0 && (
          <Meter used={memory.swapUsed} total={memory.swapTotal} label="Zajęty swap" />
        )}
      </div>
      <div className="card">
        <div className="small muted">Wolne miejsce na dysku</div>
        <div style={{ fontSize: 20, fontWeight: 650, marginTop: 4 }}>
          <Mem value={snap.disk?.available ?? null} />
        </div>
        <div className="small muted">
          {snap.disk ? (
            <>
              Razem: <span translate="no">{bytes(snap.disk.total)}</span>
            </>
          ) : (
            <NoData />
          )}
        </div>
        {snap.disk && snap.disk.total > 0 && (
          <Meter used={snap.disk.total - snap.disk.available} total={snap.disk.total} label="Zajęte miejsce na dysku" />
        )}
      </div>
    </CardGrid>
  )
}

function Warning({ snap }: { snap: ResourcesSnapshot }) {
  return (
    <>
      <MemoryWarning snap={snap} />
      <DiskWarning snap={snap} />
    </>
  )
}

function DiskWarning({ snap }: { snap: ResourcesSnapshot }) {
  if (!snap.disk || (snap.diskLevel !== 'low' && snap.diskLevel !== 'critical')) return null
  return (
    <div
      className="card"
      style={{
        display: 'flex',
        gap: 10,
        alignItems: 'flex-start',
        marginBottom: 14,
        borderColor: snap.diskLevel === 'critical' ? 'var(--danger)' : 'var(--warn)'
      }}
    >
      <TriangleAlert size={18} style={{ flex: 'none', marginTop: 2 }} />
      <div>
        <strong>{snap.diskLevel === 'critical' ? 'Dysk jest prawie pełny.' : 'Mało miejsca na dysku.'}</strong>{' '}
        <span>{`Wolne ${bytes(snap.disk.available)} z ${bytes(snap.disk.total)}.`}</span>{' '}
        <span className="muted">
          Usuń niepotrzebne worktree, zbuduj mniej naraz albo wyczyść pamięć podręczną menedżera pakietów.
        </span>
      </div>
    </div>
  )
}

function MemoryWarning({ snap }: { snap: ResourcesSnapshot }) {
  if (snap.level !== 'low' && snap.level !== 'critical') return null
  const biggest = snap.panes[0]
  return (
    <div
      className="card"
      style={{
        display: 'flex',
        gap: 10,
        alignItems: 'flex-start',
        marginBottom: 14,
        borderColor: snap.level === 'critical' ? 'var(--danger)' : 'var(--warn)'
      }}
    >
      <TriangleAlert size={18} style={{ flex: 'none', marginTop: 2 }} />
      <div>
        <strong>{snap.level === 'critical' ? 'Pamięć prawie się skończyła.' : 'Mało wolnej pamięci.'}</strong>{' '}
        <span>
          {`Wolne ${snap.memory.available === null ? '?' : bytes(snap.memory.available)} z ${bytes(snap.memory.total)}.`}
        </span>{' '}
        {biggest?.rss ? <span>{`Najwięcej zajmuje panel ${biggest.title}: ${bytes(biggest.rss)}.`}</span> : null}{' '}
        <span className="muted">Zatrzymaj zbędny proces albo zamknij nieużywany panel.</span>
      </div>
    </div>
  )
}

const copy = (p: ProcLine) =>
  attempt(async () => {
    const cells = [
      `PID ${p.pid}`,
      p.rss === null ? '' : bytes(p.rss),
      p.cpu === null ? '' : `${fmt(p.cpu, 1)}%`,
      p.ports.length ? `:${p.ports.join(' :')}` : '',
      p.command
    ]
    await navigator.clipboard.writeText(cells.filter(Boolean).join('  '))
  }, 'Skopiowano linię procesu.')

function Processes({
  usage,
  portsKnown,
  onStop
}: {
  usage: PaneUsage
  portsKnown: boolean
  onStop: (line: ProcLine) => void
}) {
  return (
    <div style={{ padding: '4px 0 10px 32px' }}>
      <div className="small muted" style={{ margin: '4px 0 6px' }}>
        Największe procesy panelu
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="table" style={{ tableLayout: 'fixed', minWidth: 720 }}>
          <thead>
            <tr>
              <th style={{ width: 70 }}>PID</th>
              <th style={{ width: 90 }}>Pamięć</th>
              <th style={{ width: 90 }}>Procesor</th>
              <th style={{ width: 80 }}>Porty</th>
              <th>Polecenie</th>
              <th style={{ width: 190 }}>
                <span className="muted">Akcje</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {usage.top.map((p) => (
              <tr key={p.pid}>
                <td style={{ fontFamily: 'var(--mono)' }}>{p.pid}</td>
                <td>
                  <Mem value={p.rss} />
                </td>
                <td>
                  <Share value={p.cpu} />
                </td>
                <td style={{ fontFamily: 'var(--mono)' }}>
                  {!portsKnown ? <NoData /> : p.ports.length ? p.ports.map((x) => `:${x}`).join(' ') : '—'}
                </td>
                <td className="ellipsis" title={p.command} style={{ fontFamily: 'var(--mono)' }}>
                  {p.command}
                </td>
                <td>
                  <span className="row" style={{ gap: 4 }}>
                    <Tooltip content="Kopiuj linię procesu">
                      <IconButton
                        label={`Kopiuj linię procesu ${p.pid}`}
                        tooltip={false}
                        size="sm"
                        onPress={() => void copy(p)}
                      >
                        <Copy />
                      </IconButton>
                    </Tooltip>
                    {p.pid === usage.rootPid ? (
                      <span className="tiny muted">proces panelu</span>
                    ) : (
                      <Button
                        variant="danger"
                        size="sm"
                        onPress={() => onStop(p)}
                        aria-label={`Zatrzymaj proces ${p.pid}`}
                      >
                        <Square /> Zatrzymaj…
                      </Button>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {usage.count > usage.top.length && (
        <div className="small muted" style={{ marginTop: 6 }}>
          {`Pokazano ${usage.top.length} z ${usage.count} procesów drzewa.`}
        </div>
      )}
    </div>
  )
}

function ConfirmStop({
  usage,
  line,
  windows,
  onClose,
  onDone
}: {
  usage: PaneUsage
  line: ProcLine
  windows: boolean
  onClose: () => void
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const stop = () =>
    attempt(async () => {
      setBusy(true)
      try {
        await api.resourcesStop({ paneId: usage.id, pid: line.pid, command: line.command })
        onDone()
      } finally {
        setBusy(false)
      }
    }, 'Wysłano sygnał zakończenia.')
  return (
    <Modal
      title="Zatrzymać ten proces?"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button variant="danger" isDisabled={busy} onPress={() => void stop()}>
            {busy ? <Spinner /> : <Square />} Zatrzymaj proces {line.pid}
          </Button>
        </>
      }
    >
      <div className="col" style={{ gap: 10 }}>
        <div>
          <div className="small muted">Proces</div>
          <code style={{ wordBreak: 'break-all' }}>{line.command}</code>
        </div>
        <div className="row wrap" style={{ gap: 18 }}>
          <div>
            <div className="small muted">PID</div>
            <code>{line.pid}</code>
          </div>
          <div>
            <div className="small muted">Panel</div>
            <span>{usage.title}</span>
          </div>
          <div>
            <div className="small muted">Pamięć</div>
            <Mem value={line.rss} />
          </div>
        </div>
        <p className="small muted">
          {windows
            ? 'Aplikacja sprawdzi jeszcze raz, że ten numer nadal należy do tego panelu i uruchamia to samo polecenie, a potem zakończy ten jeden proces. Na Windowsie kończy się on od razu. Panel działa dalej.'
            : 'Aplikacja sprawdzi jeszcze raz, że ten numer nadal należy do tego panelu i uruchamia to samo polecenie, a potem wyśle temu jednemu procesowi sygnał zakończenia (SIGTERM). Panel działa dalej.'}
        </p>
      </div>
    </Modal>
  )
}

export default function Resources() {
  const terminals = useApp((s) => s.terminals)
  const [snap, setSnap] = useState<ResourcesSnapshot>()
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string>()
  const [stopping, setStopping] = useState<{ usage: PaneUsage; line: ProcLine }>()
  const list = useRef<HTMLTableSectionElement>(null)

  const read = useCallback(
    () =>
      api
        .resourcesRead()
        .then((s) => (setSnap(s), setError('')))
        .catch((e: Error) => setError(e.message)),
    []
  )
  useEffect(() => visiblePoll(read, EVERY_MS), [read])
  useEffect(() => {
    if (!open || stopping) return undefined
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !list.current?.contains(document.activeElement)) return
      setOpen(undefined)
      focusRow(list.current, open)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open, stopping])

  const onRowKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const heads = [...(list.current?.querySelectorAll<HTMLButtonElement>('[data-pane-row]') ?? [])]
    const at = heads.indexOf(e.currentTarget)
    if (at < 0) return
    e.preventDefault()
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? heads.length - 1
          : Math.max(0, Math.min(heads.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))
    heads[next].focus()
  }

  return (
    <div className="view">
      <div className="view-head">
        <div className="titles">
          <h1>Zasoby</h1>
          <p>
            Pamięć i procesor całego drzewa procesów każdego panelu (agent, powłoki, testy, serwery, przeglądarki),
            porty, na których słuchają, i wolna pamięć komputera.
          </p>
        </div>
        <div className="toolbar">
          <span className="small muted">Odświeża co 3 s, gdy ten widok jest otwarty</span>
          <Button variant="outline" size="sm" onPress={() => void read()}>
            <RefreshCw /> Odśwież
          </Button>
        </div>
      </div>

      {!snap && !error ? (
        <Empty icon={<Spinner />} title="Czytam procesy…" text="Lista procesów systemu i porty paneli." />
      ) : !snap ? (
        <Empty icon={<TriangleAlert />} title="Nie udało się odczytać procesów" text={error}>
          <Button variant="outline" onPress={() => void read()}>
            <RefreshCw /> Spróbuj ponownie
          </Button>
        </Empty>
      ) : (
        <>
          {error && (
            <div className="small" style={{ color: 'var(--danger)', marginBottom: 8 }}>
              <TriangleAlert size={13} /> Ostatni odczyt się nie udał: {error}
            </div>
          )}
          <Warning snap={snap} />
          <Summary snap={snap} />
          {!snap.panes.length ? (
            <Empty
              icon={<Gauge />}
              title="Nie ma otwartych paneli"
              text="Tu zobaczysz, ile pamięci i procesora zajmuje każdy panel z agentem razem z jego powłokami, testami, serwerami i przeglądarkami. Najpierw uruchom agenta w widoku Agenci."
            >
              <Button onPress={() => useApp.getState().set({ view: 'agents' })}>
                <ArrowRight /> Przejdź do agentów
              </Button>
            </Empty>
          ) : (
            <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
              <table className="table" style={{ minWidth: 700 }}>
                <thead>
                  <tr>
                    <th>Panel</th>
                    <th style={{ width: 110 }}>
                      <MemoryStick size={12} aria-hidden="true" /> Pamięć
                    </th>
                    <th style={{ width: 110 }}>
                      <Cpu size={12} aria-hidden="true" /> Procesor
                    </th>
                    <th style={{ width: 90 }}>Procesy</th>
                    <th style={{ width: 150 }}>Porty</th>
                    <th style={{ width: 130 }}>
                      <span className="muted">Akcje</span>
                    </th>
                  </tr>
                </thead>
                <tbody ref={list}>
                  {snap.panes.map((u) => {
                    const expanded = open === u.id
                    const hidden = terminals.find((t) => t.id === u.id)?.hidden
                    return [
                      <tr key={u.id} className={expanded ? 'selected' : ''}>
                        <td>
                          <button
                            className="list-item as-button"
                            style={{ padding: '2px 4px' }}
                            data-pane-row={u.id}
                            aria-expanded={expanded}
                            aria-controls={`res-${u.id}`}
                            onClick={() => setOpen(expanded ? undefined : u.id)}
                            onKeyDown={onRowKey}
                          >
                            {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            <AgentAvatar id={(u.agent || u.kind) as AgentId} size={18} />
                            <span className="ellipsis">{u.title}</span>
                          </button>
                        </td>
                        <td>
                          <Mem value={u.rss} />
                        </td>
                        <td>
                          <Share value={u.cpu} />
                        </td>
                        <td>{u.rootPid === null ? <span className="muted">zakończony</span> : u.count}</td>
                        <td style={{ fontFamily: 'var(--mono)' }}>
                          {!snap.portsKnown ? <NoData /> : u.ports.length ? u.ports.map((p) => `:${p}`).join(' ') : '—'}
                        </td>
                        <td>
                          <Tooltip content={hidden ? 'To panel pomocniczy, bez miejsca w widoku Agenci' : undefined}>
                            <Button
                              variant="outline"
                              size="sm"
                              onPress={() => jump(u.id)}
                              isDisabled={hidden}

                              aria-label={`Przejdź do panelu ${u.title}`}
                            >
                              <ArrowRight /> Przejdź
                            </Button>
                          </Tooltip>
                        </td>
                      </tr>,
                      expanded && (
                        <tr key={`${u.id}-top`} id={`res-${u.id}`}>
                          <td colSpan={6} style={{ padding: 0 }}>
                            {u.top.length ? (
                              <Processes
                                usage={u}
                                portsKnown={snap.portsKnown}
                                onStop={(line) => setStopping({ usage: u, line })}
                              />
                            ) : (
                              <p className="small muted" style={{ padding: '8px 32px' }}>
                                Program tego panelu już nie działa.
                              </p>
                            )}
                          </td>
                        </tr>
                      )
                    ]
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="small muted" style={{ marginTop: 10 }}>
            Pamięć to pamięć rezydentna procesów (RSS); pamięć dzielona między procesami liczy się przy każdym z nich.
            {snap.system === 'linux' ? ' Na Linuksie procesor to średnia od startu procesu.' : ''}
            {snap.system === 'windows' ? ' Windows nie podaje udziału procesora dla procesu.' : ''}
          </p>
        </>
      )}
      {stopping && (
        <ConfirmStop
          usage={stopping.usage}
          line={stopping.line}
          windows={snap?.system === 'windows'}
          onClose={() => setStopping(undefined)}
          onDone={() => {
            const id = stopping.usage.id
            setStopping(undefined)
            void read().then(() => focusRow(list.current, id))
          }}
        />
      )}
    </div>
  )
}
