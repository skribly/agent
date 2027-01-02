/*
 * The Worktrees view: every git worktree of every project in the app in one list, with its branch, last commit and
 * its age, the distance to its upstream and to the project's main branch, whether it is clean and merged, and the
 * pane of the app that works in its folder. It reads once on opening and again on Refresh or after an action, never
 * on a timer. After the list it asks which pairs of trees will conflict when they are merged; each pair is named above
 * the list with its files and a button to the session of either side (WorktreeConflicts.tsx), and marked on both rows.
 *
 * A row is a button that opens its details (Enter or Space, Escape closes and returns to the row); the arrow keys,
 * Home and End move between rows. The details hold the actions: show the tree in the Code view (a linked tree is
 * added to the projects once, the main folder just switches the project), start an agent there through the Agents
 * view's own new session dialog, copy the path, and remove. Remove is offered only when the shared rules of
 * src/shared/worktree-board.ts allow it; otherwise the reasons are listed. The confirmation names the folder and the
 * branch, and the main process checks every rule again before it runs `git worktree remove` without --force.
 */

import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  FolderGit2,
  GitBranch,
  Lock,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  filterRows,
  removalBlockers,
  type WorktreeBoard,
  type WorktreeConflicts,
  type WorktreeFilter,
  type WorktreeRow
} from '@shared/worktree-board'
import type { AgentId } from '@shared/types'
import { AgentAvatar, Empty, Modal, Spinner } from '../components/ui'
import { ConflictingTrees } from '../components/WorktreeConflicts'
import { Segmented } from '@skribly/ui/navigation'
import { api } from '../lib/api'
import { ago, plural } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { Button } from '@skribly/ui/actions'
import { Input } from '@skribly/ui/forms'

const FILTERS: Array<{ id: WorktreeFilter; label: string }> = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'dirty', label: 'Ze zmianami' },
  { id: 'merged', label: 'Scalone' },
  { id: 'idle', label: 'Bez agenta' }
]

const HIDDEN: React.CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap'
}

const keyOf = (r: WorktreeRow) => `${r.projectId}\n${r.path}`
const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')
const focusRow = (box: HTMLElement | null, key: string) =>
  requestAnimationFrame(() =>
    [...(box?.querySelectorAll<HTMLButtonElement>('[data-row]') ?? [])].find((b) => b.dataset.row === key)?.focus()
  )
const short = (p: string) => p.replace(/^\/(?:Users|home)\/[^/]+/, '~')

function Distance({ ahead, behind, to }: { ahead?: number; behind?: number; to: string }) {
  if (ahead === undefined || behind === undefined) return null
  return (
    <span className="badge" title={`${ahead} przed i ${behind} za ${to}`}>
      <span aria-hidden="true">
        ↑{ahead} ↓{behind}
      </span>
      <span style={HIDDEN}>{`${ahead} przed i ${behind} za`}</span> {to}
    </span>
  )
}

function Facts({ row, against }: { row: WorktreeRow; against: string[] }) {
  return (
    <span className="row wrap" style={{ gap: 6 }}>
      {against.length > 0 && (
        <span className="badge danger">
          <TriangleAlert /> <span>Konflikt z</span> <span data-no-i18n>{against.join(', ')}</span>
        </span>
      )}
      {row.main && <span className="badge accent">Główny folder</span>}
      {row.detached && <span className="badge warn">Odłączony HEAD</span>}
      {row.locked && (
        <span className="badge warn">
          <Lock /> Zablokowane
        </span>
      )}
      {row.missing ? (
        <span className="badge danger">
          <TriangleAlert /> Folder nie istnieje
        </span>
      ) : row.changes === null ? (
        <span className="badge warn">Stan nieznany</span>
      ) : row.changes > 0 ? (
        <span className="badge warn">
          <TriangleAlert /> {plural(row.changes, 'zmiana', 'zmiany', 'zmian')}
        </span>
      ) : (
        <span className="badge ok">
          <Check /> Czysto
        </span>
      )}
      {!row.main && row.merged && !row.changes && (
        <span className="badge ok">
          <Check /> Scalona z {row.mainBranch}
        </span>
      )}
      {row.upstream ? (
        <Distance ahead={row.ahead} behind={row.behind} to={row.upstream} />
      ) : (
        !row.detached && <span className="badge">Bez upstreamu</span>
      )}
      {!row.main && row.mainBranch && <Distance ahead={row.aheadMain} behind={row.behindMain} to={row.mainBranch} />}
      {row.panes.map((p) => (
        <span key={p.id} className="badge info" title="Panel aplikacji pracuje w tym folderze">
          <AgentAvatar id={(p.agent || p.kind) as AgentId} size={14} /> {p.title}
        </span>
      ))}
    </span>
  )
}

function Details({ row, onRemove }: { row: WorktreeRow; onRemove: (row: WorktreeRow) => void }) {
  const { agents, projects, set, setProject, refreshProjects } = useApp()
  const blockers = removalBlockers(row)
  const project = projects.find((p) => p.id === row.projectId)
  const showInCode = () =>
    attempt(async () => {
      if (row.main || !project) setProject(row.projectId)
      else {
        const added = await api.projectAdd(row.path)
        if (!added) return
        await refreshProjects()
        setProject(added.id)
      }
      set({ view: 'code' })
    })
  const startAgent = () => {
    setProject(row.projectId)
    set({
      view: 'agents',
      pendingAgent: agents.find((a) => a.installed)?.id || 'shell',
      pendingWorkspace: norm(row.path)
    })
  }
  const copy = () =>
    attempt(async () => {
      await navigator.clipboard.writeText(row.path)
    }, 'Skopiowano ścieżkę.')
  return (
    <div className="col" style={{ gap: 10, padding: '10px 14px 14px 40px' }}>
      <div className="small" style={{ fontFamily: 'var(--mono)', wordBreak: 'break-all' }}>
        {row.path}
      </div>
      {row.commit && (
        <div className="small muted">
          Ostatni commit <code>{row.commit.hash.slice(0, 8)}</code> · {row.commit.subject} ·{' '}
          {ago(new Date(row.commit.time).toISOString())}
        </div>
      )}
      <div className="row wrap" style={{ gap: 8 }}>
        <Button variant="outline" size="sm" onPress={() => void showInCode()} isDisabled={row.missing}>
          <Code2 /> Pokaż w widoku Kod
        </Button>
        <Button variant="outline" size="sm" onPress={startAgent} isDisabled={row.missing}>
          <Bot /> Uruchom tu agenta
        </Button>
        <Button variant="outline" size="sm" onPress={() => void copy()}>
          <Copy /> Kopiuj ścieżkę
        </Button>
        {!blockers.length && (
          <Button variant="danger" size="sm" onPress={() => onRemove(row)}>
            <Trash2 /> Usuń drzewo…
          </Button>
        )}
      </div>
      {!row.main && blockers.length > 0 && (
        <div className="small muted">
          <div>Usunięcie niedostępne:</div>
          <ul style={{ margin: '4px 0 0 18px' }}>
            {blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function ConfirmRemove({ row, onClose, onDone }: { row: WorktreeRow; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const remove = () =>
    attempt(async () => {
      setBusy(true)
      try {
        await api.worktreeRemoveChecked({ projectId: row.projectId, path: row.path })
        onDone()
      } finally {
        setBusy(false)
      }
    }, 'Usunięto drzewo robocze. Gałąź została.')
  return (
    <Modal
      title="Usunąć drzewo robocze?"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button variant="danger" isDisabled={busy} onPress={() => void remove()}>
            {busy ? <Spinner /> : <Trash2 />} Usuń drzewo
          </Button>
        </>
      }
    >
      <div className="col" style={{ gap: 10 }}>
        <div>
          <div className="small muted">Folder</div>
          <code style={{ wordBreak: 'break-all' }}>{row.path}</code>
        </div>
        <div>
          <div className="small muted">Gałąź</div>
          <code style={{ wordBreak: 'break-all' }}>{row.branch || row.head.slice(0, 12)}</code>
        </div>
        <p className="small muted">
          Aplikacja uruchomi git worktree remove bez wymuszania. Folder zniknie, a gałąź i jej commity zostaną w
          repozytorium.
        </p>
      </div>
    </Modal>
  )
}

export default function Worktrees() {
  const [board, setBoard] = useState<WorktreeBoard>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [filter, setFilter] = useState<WorktreeFilter>('all')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string>()
  const [removing, setRemoving] = useState<WorktreeRow>()
  const [conflicts, setConflicts] = useState<WorktreeConflicts>()
  const list = useRef<HTMLDivElement>(null)
  const round = useRef(0)

  const read = useCallback(() => {
    const now = ++round.current
    const compare = (b: WorktreeBoard) => {
      setBoard(b)
      setError('')
      return api.worktreeConflicts().then(
        (found) => now === round.current && setConflicts(found),
        () => undefined
      )
    }
    return api
      .worktreeBoard()
      .finally(() => setBusy(false))
      .then(compare)
      .catch((e: Error) => setError(e.message))
  }, [])
  const load = () => {
    setBusy(true)
    setConflicts(undefined)
    void read()
  }
  useEffect(() => {
    void read()
  }, [read])
  useEffect(() => {
    if (!open || removing) return undefined
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !list.current?.contains(document.activeElement)) return
      setOpen(undefined)
      focusRow(list.current, open)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open, removing])

  const rows = useMemo(() => (board ? filterRows(board.rows, filter, query) : []), [board, filter, query])
  const groups = useMemo(() => {
    const out = new Map<string, WorktreeRow[]>()
    for (const r of rows) out.set(r.projectName, [...(out.get(r.projectName) || []), r])
    return [...out.entries()]
  }, [rows])

  const against = useMemo(() => {
    const names = new Map(board?.rows.map((r) => [r.path, r.branch || r.head.slice(0, 12)]))
    const out = new Map<string, string[]>()
    for (const { paths } of conflicts?.pairs ?? [])
      for (const [own, other] of [paths, paths.toReversed()])
        out.set(own, [...(out.get(own) ?? []), names.get(other) ?? short(other)])
    return out
  }, [board, conflicts])

  const onRowKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const heads = [...(list.current?.querySelectorAll<HTMLButtonElement>('[data-row]') ?? [])]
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

  const total = board?.rows.length ?? 0
  const dirty = board?.rows.filter((r) => r.changes === null || r.changes > 0).length ?? 0
  const removable = board?.rows.filter((r) => !removalBlockers(r).length).length ?? 0

  return (
    <div className="view">
      <div className="view-head">
        <div className="titles">
          <h1>Drzewa robocze</h1>
          <p>
            Wszystkie git worktree Twoich projektów w jednym miejscu: gałąź, ostatni commit, odległość od upstreamu i od
            gałęzi głównej, zmiany i panel, który w nich pracuje.
          </p>
        </div>
        <div className="toolbar">
          <Button variant="outline" size="sm" onPress={() => load()} isDisabled={busy}>
            {busy ? <Spinner /> : <RefreshCw />} Odśwież
          </Button>
        </div>
      </div>

      {!board && !error ? (
        <Empty icon={<Spinner />} title="Czytam drzewa robocze…" text="git worktree list w każdym projekcie." />
      ) : error && !board ? (
        <Empty icon={<TriangleAlert />} title="Nie udało się odczytać drzew" text={error}>
          <Button variant="outline" onPress={() => load()}>
            <RefreshCw /> Spróbuj ponownie
          </Button>
        </Empty>
      ) : !total ? (
        <Empty
          icon={<FolderGit2 />}
          title="Nie ma jeszcze drzew roboczych"
          text="Tu zobaczysz każdy git worktree projektów dodanych do aplikacji. Najpierw dodaj projekt, a potem w widoku Agenci zacznij sesję w nowym worktree, żeby agenci nie edytowali tych samych plików."
        >
          <Button onPress={() => useApp.getState().set({ view: 'agents' })}>
            <Bot /> Przejdź do agentów
          </Button>
        </Empty>
      ) : (
        <>
          <div className="toolbar" style={{ marginBottom: 12 }}>
            <label className="row" style={{ gap: 6, flex: '1 1 220px', maxWidth: 360 }}>
              <Search size={14} aria-hidden="true" />
              <Input
                className="grow"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Szukaj gałęzi, folderu, commita…"
                aria-label="Szukaj drzew roboczych"
              />
            </label>
            <Segmented
              label="Filtr"
              size="sm"
              value={filter}
              onChange={setFilter}
              options={FILTERS.map((f) => ({ value: f.id, label: f.label }))}
            />
            <output className="small muted">
              {plural(total, 'drzewo', 'drzewa', 'drzew')} · {dirty} ze zmianami · {removable} do usunięcia
            </output>
          </div>
          {error && (
            <div className="small" role="alert" style={{ color: 'var(--danger)', marginBottom: 8 }}>
              <TriangleAlert size={13} /> {error}
            </div>
          )}
          {board?.errors.map((e) => (
            <div key={e.projectId} className="small muted" style={{ marginBottom: 6 }}>
              <TriangleAlert size={13} /> {e.projectName}: {e.message}
            </div>
          ))}
          {board && conflicts && <ConflictingTrees rows={board.rows} found={conflicts} />}
          {!rows.length ? (
            <Empty icon={<Search />} title="Nic nie pasuje" text="Zmień filtr albo wyszukiwanie." />
          ) : (
            <div ref={list} className="col" style={{ gap: 16 }}>
              {groups.map(([name, items]) => (
                <section key={name} aria-label={name}>
                  <h2 className="small muted" style={{ margin: '0 0 6px', fontWeight: 600 }}>
                    {name}
                  </h2>
                  <ul className="card" style={{ listStyle: 'none', margin: 0, padding: 4 }}>
                    {items.map((row) => {
                      const key = keyOf(row)
                      const expanded = open === key
                      const id = `wt-${btoa(encodeURIComponent(key)).replace(/[^\w]/g, '')}`
                      return (
                        <li key={key} style={{ borderRadius: 7, background: expanded ? 'var(--hover)' : undefined }}>
                          <button
                            className="list-item as-button"
                            data-row={key}
                            aria-expanded={expanded}
                            aria-controls={id}
                            onClick={() => setOpen(expanded ? undefined : key)}
                            onKeyDown={onRowKey}
                            style={{ alignItems: 'flex-start' }}
                          >
                            {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            <span className="col grow" style={{ gap: 4, minWidth: 0 }}>
                              <span className="row" style={{ gap: 6, minWidth: 0 }}>
                                <GitBranch size={14} aria-hidden="true" />
                                <strong className="ellipsis wt-branch">{row.branch || row.head.slice(0, 12)}</strong>
                                <span className="meta ellipsis" style={{ fontFamily: 'var(--mono)' }}>
                                  {short(row.path)}
                                </span>
                              </span>
                              <Facts row={row} against={against.get(row.path) ?? []} />
                              {row.commit && (
                                <span className="meta ellipsis">
                                  {row.commit.subject} · {ago(new Date(row.commit.time).toISOString())}
                                </span>
                              )}
                            </span>
                          </button>
                          {expanded && (
                            <div id={id}>
                              <Details row={row} onRemove={setRemoving} />
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      )}
      {removing && (
        <ConfirmRemove
          row={removing}
          onClose={() => setRemoving(undefined)}
          onDone={() => {
            setRemoving(undefined)
            setOpen(undefined)
            load()
          }}
        />
      )}
    </div>
  )
}
