/*
 * The Plan view: the Markdown checkboxes of the open project's plan files (TODO.md, .docs/TODO.md, a folder of step
 * files; the list of path patterns is kept in the project's settings and edited here). It shows the project's
 * totals, then per file and per heading how many items are done and open, as a bar with the numbers written out,
 * and below the open items with a search. An item opens in the Code view at its line, is copied, or is handed to
 * an agent as a task with a prompt the person edits first. The view reads files only and never ticks a box. It
 * reloads when a plan file changes, asking only while the window is visible. Arrow keys, Home and End move between
 * the open items; Enter or Space opens one.
 */

import {
  AlertTriangle,
  Bot,
  ChevronRight,
  Copy,
  FileText,
  FolderCog,
  ListChecks,
  RefreshCw,
  Search,
  Tag
} from 'lucide-react'
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Project } from '@shared/types'
import { DEFAULT_PLAN_PATTERNS, planPrompt, type PlanFileError, type PlanOpenItem, type PlanScan } from '@shared/plan'
import { splitPatterns } from '@shared/path-pattern'
import { AgentHandoff } from '../components/AgentHandoff'
import { groupByLabel, matchesLabel, todoItemKey } from '@shared/labels'
import {
  ItemLabels,
  LabelButton,
  LabelFilterBar,
  LabelManager,
  useLabelMenu,
  useProjectLabels
} from '../components/Labels'
import { useCode } from '../components/code/store'
import { Choice, Empty, Modal, Spinner } from '../components/ui'
import { api } from '../lib/api'
import { useStampWatch } from '../lib/stamp-watch'
import { attempt, useApp } from '../store/app'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { Input } from '@skribly/ui/forms'

const ALL_FILES = '__all__'

const SHOWN = 400

const FILE_ERROR: Record<PlanFileError, string> = {
  'too-large': 'plik jest za duży (ponad 4 MB)',
  encoding: 'plik nie jest zapisany w UTF-8',
  unreadable: 'nie udało się odczytać pliku'
}

type Load = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; scan: PlanScan }

function Progress({ done, open }: { done: number; open: number }) {
  const total = done + open
  const pct = total ? Math.round((done / total) * 100) : 0
  return (
    <span className="plan-progress">
      <span className="plan-bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
      <span className="plan-numbers">
        {done}/{total} · {pct}%
      </span>
    </span>
  )
}

function PathsDialog({
  patterns,
  onSave,
  onClose
}: {
  patterns: string[]
  onSave: (list: string[]) => Promise<void>
  onClose: () => void
}) {
  const [text, setText] = useState(patterns.join('\n'))
  const [busy, setBusy] = useState(false)
  const id = useId()
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const { refused } = splitPatterns(lines)
  return (
    <Modal
      title="Ścieżki planu"
      onClose={onClose}
      footer={
        <>
          <Button
            variant="outline"
            style={{ marginInlineEnd: 'auto' }}
            onPress={() => setText(DEFAULT_PLAN_PATTERNS.join('\n'))}
          >
            Przywróć domyślne
          </Button>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button
            isDisabled={busy || refused.length > 0}
            onPress={() =>
              void (async () => {
                setBusy(true)
                try {
                  await onSave(lines)
                } finally {
                  setBusy(false)
                }
              })()
            }
          >
            Zapisz
          </Button>
        </>
      }
    >
      <div className="col" style={{ gap: 10 }}>
        <p className="small muted" style={{ margin: 0 }}>
          Jeden wzór w wierszu, względem folderu projektu. <code>*</code> to dowolna nazwa w jednym folderze,{' '}
          <code>**</code> to dowolna liczba folderów. Ścieżka poza folder projektu jest odrzucana.
        </p>
        <label className="field">
          <span>Wzory ścieżek</span>
          <textarea
            className="sk-textarea sk-textarea--mono"
            rows={7}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-describedby={refused.length ? `${id}-err` : undefined}
            style={{ fontSize: 12 }}
          />
        </label>
        {refused.length > 0 && (
          <p id={`${id}-err`} className="small plan-warn" role="alert">
            <AlertTriangle size={14} aria-hidden="true" /> Odrzucone, bo wychodzą poza folder projektu:{' '}
            {refused.map((r) => (
              <code key={r}>{r}</code>
            ))}
          </p>
        )}
      </div>
    </Modal>
  )
}

export default function Plan() {
  const project = useApp((s) => s.projects.find((p) => p.id === s.projectId))
  if (!project)
    return (
      <div className="view">
        <Empty
          icon={<ListChecks />}
          title="Wybierz projekt"
          text="Plan pokazuje pola wyboru z plików Markdown projektu. Wybierz albo dodaj projekt na górnym pasku."
        />
      </div>
    )
  return <PlanBody key={`${project.id}\n${(project.config.planPaths ?? []).join('\n')}`} project={project} />
}

function PlanBody({ project }: { project: Project }) {
  const { setView, refreshProjects, toast } = useApp()
  const projectId = project.id
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [query, setQuery] = useState('')
  const [file, setFile] = useState('')
  const [handoff, setHandoff] = useState<PlanOpenItem>()
  const [editing, setEditing] = useState(false)
  const { labels } = useProjectLabels()
  const labelMenu = useLabelMenu()
  const [labelFilter, setLabelFilter] = useState('')
  const [grouped, setGrouped] = useState(false)
  const [managing, setManaging] = useState(false)
  useEffect(() => () => useApp.getState().set({ labelTarget: undefined }), [])
  const list = useRef<HTMLUListElement>(null)
  const searchId = useId()
  const fileId = useId()

  useEffect(() => {
    let alive = true
    api.planScan(projectId).then(
      (scan) => alive && setLoad({ status: 'ready', scan }),
      (error: Error) => alive && setLoad({ status: 'error', error: error.message })
    )
    return () => {
      alive = false
    }
  }, [projectId])

  const rescan = () =>
    api.planScan(projectId).then(
      (scan) => setLoad({ status: 'ready', scan }),
      (error: Error) => setLoad({ status: 'error', error: error.message })
    )
  useStampWatch(projectId, () => api.planStamp(projectId), rescan)
  const retry = () => {
    if (load.status !== 'ready') setLoad({ status: 'loading' })
    void rescan()
  }

  const scan = load.status === 'ready' ? load.scan : undefined
  const items = useMemo(() => {
    if (!scan) return []
    const q = query.trim().toLowerCase()
    return scan.items.filter(
      (i) =>
        (!file || i.file === file) &&
        matchesLabel(labels, todoItemKey(i.file, i.text), labelFilter) &&
        (!q || `${i.text}\n${i.file}\n${i.heading}`.toLowerCase().includes(q))
    )
  }, [scan, query, file, labels, labelFilter])
  const shownItems = items.slice(0, SHOWN)
  const groups = useMemo(
    () =>
      grouped
        ? groupByLabel(labels, shownItems, (i) => todoItemKey(i.file, i.text))
        : [{ id: '', name: '', items: shownItems }],
    [grouped, labels, shownItems]
  )

  const openAt = (path: string, line: number) => {
    if (!projectId) return
    const code = useCode.getState()
    code.load(projectId)
    code.openFile(path, { line, col: 1 })
    setView('code')
  }
  const copy = (item: PlanOpenItem) =>
    void navigator.clipboard.writeText(item.text).then(
      () => toast('ok', 'Skopiowano pozycję.'),
      () => toast('error', 'Nie udało się skopiować.')
    )

  const onListKey = (e: React.KeyboardEvent) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || !list.current) return
    const rows = [...list.current.querySelectorAll<HTMLButtonElement>('[data-row]')]
    if (!rows.length) return
    const at = rows.findIndex((r) => r.closest('li')?.contains(document.activeElement))
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? rows.length - 1
          : Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))
    e.preventDefault()
    rows[next].focus()
  }

  const savePatterns = (lines: string[]) =>
    attempt(async () => {
      const same =
        lines.length === DEFAULT_PLAN_PATTERNS.length && lines.every((l, i) => l === DEFAULT_PLAN_PATTERNS[i])
      await api.projectUpdate(project.id, { config: { planPaths: same ? [] : lines } })
      await refreshProjects()
      setEditing(false)
    }, 'Zapisano ścieżki planu.')

  const patterns = scan?.patterns ?? project.config.planPaths ?? DEFAULT_PLAN_PATTERNS
  const total = scan ? scan.done + scan.open : 0

  return (
    <div className="view plan-view">
      <div className="view-head">
        <div className="titles">
          <h1>Plan</h1>
          <p>
            Pola wyboru z plików planu projektu: co zrobione, co otwarte i gdzie. Widok tylko czyta pliki — pole
            zaznaczasz w pliku albo zlecasz to agentowi.
          </p>
        </div>
        <div className="toolbar">
          <Button variant="outline" onPress={() => setManaging(true)}>
            <Tag aria-hidden="true" /> Etykiety
          </Button>
          <Button variant="outline" onPress={() => setEditing(true)}>
            <FolderCog aria-hidden="true" /> Ścieżki planu
          </Button>
          <Tooltip content="Odśwież plan">
            <Button variant="outline" onPress={retry} aria-label="Odśwież plan">
              <RefreshCw aria-hidden="true" />
            </Button>
          </Tooltip>
        </div>
      </div>

      {load.status === 'loading' ? (
        <output className="empty">
          <Spinner />
          <span>Wczytywanie planu…</span>
        </output>
      ) : load.status === 'error' ? (
        <Empty icon={<AlertTriangle />} title="Nie udało się wczytać planu" text={load.error}>
          <Button onPress={retry}>
            <RefreshCw aria-hidden="true" /> Spróbuj ponownie
          </Button>
        </Empty>
      ) : !scan || !scan.files.length ? (
        <Empty
          icon={<ListChecks />}
          title="Nie znaleziono planu"
          text="Plan to pliki Markdown z polami wyboru (- [ ] otwarte, - [x] zrobione). Dodaj do projektu plik TODO.md z taką listą albo wskaż, gdzie projekt trzyma plan."
        >
          <div className="col" style={{ gap: 10, alignItems: 'center' }}>
            <div className="row wrap" style={{ justifyContent: 'center', gap: 6 }}>
              {patterns.map((p) => (
                <code key={p} className="small">
                  {p}
                </code>
              ))}
            </div>
            <Button onPress={() => setEditing(true)}>
              <FolderCog aria-hidden="true" /> Ustaw ścieżki planu
            </Button>
          </div>
          {scan && scan.refused.length > 0 && <Refused list={scan.refused} />}
        </Empty>
      ) : (
        <>
          <section className="card plan-total" aria-label="Postęp projektu">
            <div className="plan-total-text">
              <strong translate="no">{project.name}</strong>
              <span>
                {`${scan.done} z ${total} zrobione · ${scan.open} otwarte · plików planu: ${scan.files.length}`}
              </span>
            </div>
            <Progress done={scan.done} open={scan.open} />
          </section>
          {scan.refused.length > 0 && <Refused list={scan.refused} />}
          {scan.truncated && (
            <p className="small plan-warn" role="note">
              <AlertTriangle size={14} aria-hidden="true" /> Plan jest bardzo duży — pokazano część plików albo pozycji.
              Zawęź ścieżki planu.
            </p>
          )}

          <div className="plan-grid">
            <section className="plan-files" aria-labelledby={`${fileId}-h`}>
              <h2 id={`${fileId}-h`} className="plan-h2">
                Pliki i sekcje
              </h2>
              {scan.files.map((f) => (
                <details key={f.path} className="plan-file" open={scan.files.length <= 4}>
                  <summary>
                    <ChevronRight className="plan-chevron" size={14} aria-hidden="true" />
                    <FileText size={14} aria-hidden="true" />
                    <span className="plan-path" title={f.path} translate="no">
                      {f.path}
                    </span>
                    {f.error ? (
                      <span className="badge warn">
                        <AlertTriangle size={12} aria-hidden="true" /> {FILE_ERROR[f.error]}
                      </span>
                    ) : (
                      <Progress done={f.done} open={f.open} />
                    )}
                  </summary>
                  {!f.error && (
                    <ul className="plan-sections">
                      {f.sections.map((s) => (
                        <li key={`${s.line}-${s.title}`}>
                          <button
                            className="plan-section"
                            onClick={() => openAt(f.path, Math.max(1, s.line))}
                            title="Otwórz w widoku Kod"
                          >
                            <span className="ellipsis" style={{ paddingInlineStart: Math.max(0, s.level - 1) * 10 }}>
                              {s.title ? <span translate="no">{s.title}</span> : 'Bez nagłówka'}
                            </span>
                            <Progress done={s.done} open={s.open} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              ))}
            </section>

            <section className="plan-open" aria-labelledby={`${searchId}-h`}>
              <h2 id={`${searchId}-h`} className="plan-h2">
                Otwarte pozycje <span className="muted">({scan.open})</span>
              </h2>
              <div className="plan-filters">
                <div className="plan-search">
                  <Search size={14} aria-hidden="true" />
                  <Input
                    id={searchId}

                    type="search"
                    placeholder="Szukaj w otwartych pozycjach"
                    aria-label="Szukaj w otwartych pozycjach"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && query) {
                        e.stopPropagation()
                        setQuery('')
                      }
                      if (e.key === 'ArrowDown') {
                        e.preventDefault()
                        list.current?.querySelector<HTMLButtonElement>('[data-row]')?.focus()
                      }
                    }}
                  />
                </div>
                <Choice
                  label="Plik"
                  value={file || ALL_FILES}
                  onChange={(value) => setFile(value === ALL_FILES ? '' : value)}
                  options={[
                    { value: ALL_FILES, label: 'Wszystkie pliki' },
                    ...scan.files
                      .filter((f) => f.open > 0)
                      .map((f) => ({ value: f.path, label: `${f.path} (${f.open})` }))
                  ]}
                />
              </div>
              {(labels.defs.length > 0 || labelFilter) && (
                <LabelFilterBar
                  labels={labels}
                  filter={labelFilter}
                  onFilter={setLabelFilter}
                  grouped={grouped}
                  onGroup={setGrouped}
                  onManage={() => setManaging(true)}
                />
              )}
              <output className="sr-only" aria-live="polite">
                {query || file || labelFilter ? `Znaleziono: ${items.length}` : ''}
              </output>
              {!scan.open ? (
                <p className="plan-none">Wszystko zrobione — w plikach planu nie ma otwartych pozycji.</p>
              ) : !items.length ? (
                <p className="plan-none">Żadna otwarta pozycja nie pasuje do wyszukiwania.</p>
              ) : (
                <div role="presentation" onKeyDown={onListKey}>
                  <ul className="plan-items" ref={list} aria-label="Otwarte pozycje">
                    {groups.map((g) => (
                      <Fragment key={g.id}>
                        {g.id && (
                          <li className="plan-group" role="presentation">
                            {g.name || 'Bez etykiety'} ({g.items.length})
                          </li>
                        )}
                        {g.items.map((item) => {
                          const n = shownItems.indexOf(item)
                          return (
                            <li key={`${g.id}:${item.file}:${item.line}`} className="plan-item">
                              <button
                                data-row
                                onFocus={() =>
                                  useApp.getState().set({
                                    labelTarget: {
                                      itemKey: todoItemKey(item.file, item.text),
                                      title: item.text.slice(0, 60)
                                    }
                                  })
                                }
                                onContextMenu={labelMenu.onContextMenu(todoItemKey(item.file, item.text))}
                                className="plan-item-main"
                                onClick={() => openAt(item.file, item.line)}
                                title="Otwórz w widoku Kod"
                                style={{ paddingInlineStart: 10 + Math.min(item.depth, 4) * 14 }}
                              >
                                <span className="plan-box" aria-hidden="true" />
                                <span className="plan-item-text" id={`${searchId}-t${n}`} translate="no">
                                  {item.text}
                                </span>
                                <ItemLabels labels={labels} itemKey={todoItemKey(item.file, item.text)} />
                                <span className="plan-item-meta" translate="no">
                                  {item.file}:{item.line}
                                  {item.heading ? ` · ${item.heading}` : ''}
                                </span>
                              </button>
                              <LabelButton
                                itemKey={todoItemKey(item.file, item.text)}
                                openAt={labelMenu.openAt}
                                describedBy={`${searchId}-t${n}`}
                              />
                              <IconButton
                                label="Kopiuj pozycję"
                                size="sm"
                                onPress={() => copy(item)}

                                aria-describedby={`${searchId}-t${n}`}
                              >
                                <Copy aria-hidden="true" />
                              </IconButton>
                              <IconButton
                                label="Przekaż agentowi jako zadanie"
                                size="sm"
                                onPress={() => setHandoff(item)}

                                aria-describedby={`${searchId}-t${n}`}
                              >
                                <Bot aria-hidden="true" />
                              </IconButton>
                            </li>
                          )
                        })}
                      </Fragment>
                    ))}
                  </ul>
                </div>
              )}
              {items.length > SHOWN && (
                <p className="small muted">{`Pokazano ${SHOWN} z ${items.length} — zawęź wyszukiwanie.`}</p>
              )}
            </section>
          </div>
        </>
      )}

      {labelMenu.menu}
      {managing && <LabelManager onClose={() => setManaging(false)} />}
      {editing && <PathsDialog patterns={patterns} onSave={savePatterns} onClose={() => setEditing(false)} />}
      {handoff && (
        <AgentHandoff
          title="Przekaż pozycję planu agentowi"
          subject={`${handoff.file}:${handoff.line}`}
          prompt={planPrompt(handoff)}
          sessionTitle={`Plan: ${handoff.text.slice(0, 40)}`}
          onClose={() => setHandoff(undefined)}
        />
      )}
    </div>
  )
}

function Refused({ list }: { list: string[] }) {
  return (
    <p className="small plan-warn" role="note">
      <AlertTriangle size={14} aria-hidden="true" /> Pominięte ścieżki planu, bo wychodzą poza folder projektu:{' '}
      {list.map((r) => (
        <code key={r}>{r}</code>
      ))}
    </p>
  )
}
