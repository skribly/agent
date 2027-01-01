/*
 * This component lists project tasks and provides filtering, searching, and task creation controls.
 * The renderer uses it to browse work items and open their detailed management view.
 *
 * Search results come from the tracker, not only from tasks assigned to the user. The default filter is the
 * tracker assigned to the current project in Settings, Projects. After an action in the tracker the list
 * gets fresh details and the same state.
 */

import { FilePlus2, Inbox, ListTodo, Play, Plus, RefreshCw, Search, Settings2, Tag } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AgentId, LocalTask, Task, TrackerAccount, TrackerChange } from '@shared/types'
import { activeProjects } from '@shared/project-archive'
import { AgentAvatar, Empty, Markdown, Modal, RefInput, Spinner } from '../components/ui'
import { api, on } from '../lib/api'
import { ago } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { TaskFiles } from '../components/TaskFiles'
import { TaskNotes } from '../components/TaskNotes'
import { ChangedBadge, ChangedBox } from '../components/TrackerChanged'
import { TaskStages, pickText, useStageInfo } from '../components/TaskStages'
import { TaskDrafts } from '../components/TaskDrafts'
import { TaskTokens } from '../components/TaskTokens'
import { TaskLifecycle } from '../components/TaskLifecycle'
import { EditLocalText } from '../components/TaskOwnFields'
import {
  ItemLabels,
  LabelBadge,
  LabelButton,
  LabelFilterBar,
  LabelManager,
  useLabelMenu,
  useProjectLabels
} from '../components/Labels'
import { migrateLegacyLabels, groupByLabel, labelsOf, matchesLabel, taskItemKey } from '@shared/labels'
import { SideResizer, usePaneWidth } from '../components/SideResizer'
import { StartQueue } from '../components/StartQueue'
import { ParallelNotice, SetupForm, useBusy, type SetupAnswer } from '../components/WorktreePool'
import { SIZE_LABEL, suggestModel } from '@shared/task-stages'
import { cleanCopyList } from '@shared/worktree-pool'
import { NewTaskModal, TaskActions } from './TaskManage'
import { Button, IconButton } from '@skribly/ui/actions'
import { Checkbox, Input, Select } from '@skribly/ui/forms'

const pickKey = (t: Task) => `${t.trackerId}:${t.key}`

const openInTracker = (t: Task) => {
  if (t.url) void attempt(() => api.openExternal(t.url))
}

const focusOnMount = (el: HTMLElement | null) => {
  el?.focus()
}

const KIND_LABEL: Record<string, string> = {
  skribly: 'Skribly Tracker',
  redmine: 'Redmine',
  jira: 'Jira',
  github: 'GitHub',
  gitlab: 'GitLab',
  linear: 'Linear',
  local: 'Własne'
}
const STAGE_COLOR: Record<LocalTask['stage'], string> = {
  analiza: 'info',
  implementacja: 'accent',
  weryfikacja: 'warn',
  gotowe: 'ok'
}

function StartTask({ task, onClose }: { task: Task; onClose: () => void }) {
  const { agents, projects, projectId, refreshProjects, refreshTerminals, set, settings } = useApp()
  const [useSuggestion, setUseSuggestion] = useState(true)
  const installed = agents.filter((a) => a.installed)
  const [agent, setAgent] = useState<AgentId>(
    installed.find((a) => a.id === settings?.defaultAgent)?.id || installed[0]?.id || 'claude'
  )
  const [project, setProject] = useState(projectId || activeProjects(projects)[0]?.id || '')
  const [branch, setBranch] = useState(true)
  const [worktree, setWorktree] = useState(false)
  const info = useStageInfo(task, project)
  const pick = suggestModel(settings?.stageModels, agent, 'start', info?.size)
  const config = projects.find((p) => p.id === project)?.config
  const busy = useBusy(project, task.key)
  const auto = config?.parallel === 'auto' && Boolean(busy?.busy)
  const inTree = worktree || auto
  const [setup, setSetup] = useState<SetupAnswer>({ command: '', copy: '', noWait: false })
  const go = () =>
    attempt(async () => {
      if (inTree && config && !config.worktreeAsked) {
        await api.projectUpdate(project, {
          config: {
            ...config,
            worktreeAsked: true,
            worktreeSetup: setup.command.trim() || undefined,
            worktreeCopy: cleanCopyList(setup.copy)
          }
        })
        await refreshProjects()
      }
      const r = await api.taskStart({
        projectId: project,
        task,
        agent,
        createBranch: branch || worktree,
        worktree,
        waitSetup: !setup.noWait,
        ...(useSuggestion ? { model: pick.model, effort: pick.effort } : {})
      })
      await refreshTerminals()
      set({ view: 'agents', focusTerminal: r.terminal.id })
      useApp
        .getState()
        .toast(
          'ok',
          `Zadanie ${task.key} rozpoczęte${r.branch ? ` na gałęzi ${r.branch}` : ''}. Treść czeka w ${r.dir.split(/[\\/]/).slice(-3).join('/')}.`
        )
      if (r.setup?.startsWith('failed'))
        useApp
          .getState()
          .toast('error', `Przygotowanie worktree nie powiodło się (${r.setup.slice(8)}). Agent wystartował.`)
      else if (r.setup === 'running')
        useApp.getState().toast('ok', 'Przygotowanie worktree trwa w tle; agent już działa.')
      onClose()
    })
  return (
    <Modal
      title={`Zacznij: ${task.key}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!project || !installed.length} onPress={() => void go()}>
            <Play /> Zacznij
          </Button>
        </>
      }
    >
      <p className="muted">
        Skribly zapisze treść i komentarze w <code>.skribly/tasks/{task.key}/TASK.md</code> (poza gitem), założy plik
        stanu i uruchomi agenta z poleceniem, żeby najpierw przeczytał zadanie i zaproponował plan. Agent nie pobiera
        zadania sam, więc nie zużywa na to tokenów.
      </p>
      <Select
        label="Projekt"
        items={activeProjects(projects, project).map((p) => ({ id: p.id, label: p.name }))}
        selectedKey={project}
        onSelectionChange={(k) => setProject(String(k))}
      />
      <div className="field">
        <span>Agent</span>
        <div className="row wrap">
          {installed.map((a) => (
            <Button
              key={a.id}
              variant={agent === a.id ? 'primary' : 'outline'}
              size="sm"
              onPress={() => setAgent(a.id)}
            >
              <AgentAvatar id={a.id} size={16} /> {a.name}
            </Button>
          ))}
          {!installed.length && (
            <span className="muted">Nie wykryto żadnego agenta — zainstaluj go w Ustawieniach → Agenci.</span>
          )}
        </div>
      </div>
      {(pick.model || pick.effort) && (
        <Checkbox isSelected={useSuggestion} onChange={setUseSuggestion}>
          Model według rozmiaru ({SIZE_LABEL[pick.size]}): {pickText(pick)}
        </Checkbox>
      )}
      {busy && <ParallelNotice busy={busy} auto={auto} chosen={worktree} onParallel={() => setWorktree(true)} />}
      <Checkbox isSelected={branch} isDisabled={worktree} onChange={setBranch}>
        Załóż gałąź według wzoru projektu (tylko przy czystym repozytorium)
      </Checkbox>
      <Checkbox isSelected={worktree} onChange={setWorktree}>
        W osobnym worktree — agent pracuje we własnej kopii, a Ty i inni agenci dalej w swojej
      </Checkbox>
      {inTree && config && (
        <SetupForm
          asked={Boolean(config.worktreeAsked)}
          hasSetup={Boolean(config.worktreeSetup)}
          value={setup}
          onChange={setSetup}
        />
      )}
    </Modal>
  )
}

function OwnTask({ onCreate, onClose }: { onCreate: (t: Task) => void; onClose: () => void }) {
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  return (
    <Modal
      title="Własne zadanie"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button
            isDisabled={!title.trim()}
            onPress={() =>
              onCreate({
                key: `W-${new Date().toISOString().slice(5, 16).replace(/[-T:]/g, '')}`,
                trackerId: 'local',
                trackerKind: 'local',
                title,
                status: 'Nowe',
                url: '',
                updated: new Date().toISOString(),
                labels: [],
                description: text
              })
            }
          >
            Dalej
          </Button>
        </>
      }
    >
      <label className="field">
        <span>Tytuł</span>
        <RefInput
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="np. Poprawić sugestie w wyszukiwarce"
          ref={focusOnMount}
        />
      </label>
      <label className="field">
        <span>Opis (Markdown)</span>
        <textarea
          className="sk-textarea"
          rows={8}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Co ma być zrobione, gdzie szukać, kryteria akceptacji…"
        />
      </label>
    </Modal>
  )
}

export default function Tasks() {
  const { agents, projects, projectId, setView, settings } = useApp()
  const [accounts, setAccounts] = useState<TrackerAccount[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [local, setLocal] = useState<LocalTask[]>([])
  const [archived, setArchived] = useState<LocalTask[]>([])
  const [showArchive, setShowArchive] = useState(false)
  const { labels, save: saveLabels } = useProjectLabels()
  const labelMenu = useLabelMenu()
  const [labelFilter, setLabelFilter] = useState('')
  const [grouped, setGrouped] = useState(false)
  const [managing, setManaging] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Task>()
  const [editing, setEditing] = useState<string>()
  const sidePane = usePaneWidth('skribly.tasks.side', 420, 260, 720)
  const [detail, setDetail] = useState<Task>()
  const [starting, setStarting] = useState<Task>()
  const [own, setOwn] = useState(false)
  const [lookup, setLookup] = useState('')
  const [creating, setCreating] = useState(false)
  const [found, setFound] = useState<Task[]>()
  const [searching, setSearching] = useState(false)
  const [changes, setChanges] = useState<TrackerChange[]>([])
  const [shownChange, setShownChange] = useState<TrackerChange>()
  const [picked, setPicked] = useState<string[]>([])
  const searchSeq = useRef(0)
  useEffect(() => {
    useApp.getState().set({
      labelTarget: detail
        ? { itemKey: taskItemKey(detail.trackerId, detail.key), title: `${detail.key} ${detail.title}` }
        : undefined
    })
    return () => useApp.getState().set({ labelTarget: undefined })
  }, [detail?.trackerId, detail?.key])
  const current = projects.find((p) => p.id === projectId)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const acc = await api.trackersList()
      setAccounts(acc)
      setFilter((f) =>
        f === 'all' && current?.config.trackerId && acc.some((a) => a.id === current.config.trackerId)
          ? current.config.trackerId
          : f
      )
      const merged = await api.taskSyncMerged().catch(() => [])
      if (merged.length) useApp.getState().toast('ok', `Scalone zadania: ${merged.join(', ')}.`)
      setLocal(await api.localTasks())
      setArchived(await api.localTasks(undefined, true))
      const legacy = await api.taskLabels().catch(() => ({}))
      if (current && Object.keys(legacy).length) {
        await saveLabels(migrateLegacyLabels(current.config.labels, legacy))
        await Promise.all(
          Object.keys(legacy).map((id) => {
            const [trackerId, ...rest] = id.split(':')
            return api.taskLabelsSet(trackerId, rest.join(':'), [])
          })
        )
      }
      if (acc.some((a) => a.hasSecret)) setTasks(await api.tasksMine())
      setChanges(await api.trackerChanges())
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void load()
  }, [])

  useEffect(() => on('tracker:changes', (p) => setChanges(p.changes)), [])

  const changeOf = (t: { trackerId?: string; key: string }) =>
    changes.find((c) => c.key === t.key && (!t.trackerId || t.trackerId === 'local' || c.trackerId === t.trackerId))

  useEffect(() => {
    if (!selected) return setDetail(undefined)
    setDetail(selected)
    const change = changeOf(selected)
    setShownChange(change)
    if (change) void api.trackerChangeSeen(change.trackerId, change.key)
    if (selected.trackerKind === 'local') return
    void api
      .taskGet(selected.trackerId, selected.key)
      .then(setDetail)
      .catch(() => undefined)
  }, [selected])

  const searchTracker = async (text = query) => {
    const q = text.trim()
    const seq = ++searchSeq.current
    if (q.length < 2 || !accounts.some((a) => a.hasSecret)) return setFound(undefined)
    setSearching(true)
    try {
      const trackerId = filter === 'all' ? undefined : filter
      const project = trackerId && current?.config.trackerId === trackerId ? current.config.trackerProject : undefined
      const r = await api.taskSearch(q, { trackerId, project })
      if (seq === searchSeq.current) setFound(r)
    } catch (e) {
      if (seq === searchSeq.current) {
        setFound([])
        useApp.getState().toast('error', (e as Error).message)
      }
    } finally {
      if (seq === searchSeq.current) setSearching(false)
    }
  }
  useEffect(() => {
    if (query.trim().length < 3) {
      searchSeq.current++
      setSearching(false)
      return setFound(undefined)
    }
    const timer = setTimeout(() => void searchTracker(), 700)
    return () => clearTimeout(timer)
  }, [query, filter])

  const refreshDetail = async () => {
    if (!detail || detail.trackerKind === 'local') return
    const fresh = await api.taskGet(detail.trackerId, detail.key)
    setDetail(fresh)
    const same = (t: Task) => t.trackerId === fresh.trackerId && t.key === fresh.key
    setTasks((all) => all.map((t) => (same(t) ? { ...t, ...fresh } : t)))
    setFound((all) => all?.map((t) => (same(t) ? { ...t, ...fresh } : t)))
  }

  const shown = useMemo(
    () =>
      tasks.filter(
        (t) =>
          (filter === 'all' || t.trackerId === filter) &&
          matchesLabel(labels, taskItemKey(t.trackerId, t.key), labelFilter) &&
          (!query || `${t.key} ${t.title} ${t.labels.join(' ')}`.toLowerCase().includes(query.toLowerCase()))
      ),
    [tasks, filter, query, labels, labelFilter]
  )

  const togglePick = (t: Task, checked: boolean) =>
    setPicked((all) =>
      checked ? [...all.filter((k) => k !== pickKey(t)), pickKey(t)] : all.filter((k) => k !== pickKey(t))
    )
  const estimateAll = () =>
    attempt(async () => {
      const agent =
        agents.find((a) => a.installed && a.id === settings?.defaultAgent) || agents.find((a) => a.installed)
      if (!projectId || !agent) throw new Error('Wybierz projekt i zainstaluj agenta, żeby wycenić zadania.')
      const pick = suggestModel(settings?.stageModels, agent.id, 'estimate', undefined)
      const chosen = tasks.filter((t) => picked.includes(pickKey(t)))
      await api.startQueueAdd(
        chosen.map((t) => ({
          kind: 'estimate' as const,
          projectId,
          trackerId: t.trackerId,
          key: t.key,
          agent: agent.id,
          model: pick.model,
          effort: pick.effort
        }))
      )
      setPicked([])
      useApp.getState().toast('ok', `${chosen.length} zadań czeka w kolejce startów.`)
    })

  const taskRow = (t: Task) => (
    <div
      key={`${t.trackerId}:${t.key}`}
      className="row task-pick"
      style={{ gap: 2, alignItems: 'stretch' }}
      onContextMenu={labelMenu.onContextMenu(taskItemKey(t.trackerId, t.key))}
    >
      <Checkbox isSelected={picked.includes(pickKey(t))} onChange={(checked) => togglePick(t, checked)}>
        <span className="sr-only">Zaznacz {t.key}</span>
      </Checkbox>
      <button
        type="button"
        className={`list-item as-button grow ${selected?.key === t.key ? 'active' : ''}`}
        onClick={() => setSelected(t)}
        onDoubleClick={() => openInTracker(t)}
      >
        <div className="grow">
          <div className="row" style={{ gap: 6 }}>
            <code className="muted">{t.key}</code>
            <span className="badge">{t.status}</span>
            {t.priority && <span className="tiny muted">{t.priority}</span>}
            {changeOf(t) && <ChangedBadge />}
          </div>
          <div className="ellipsis" style={{ marginTop: 2 }}>
            {t.title}
          </div>
          <div className="meta ellipsis">
            {KIND_LABEL[t.trackerKind]} · {t.project} · {ago(t.updated)}
          </div>
          <ItemLabels labels={labels} itemKey={taskItemKey(t.trackerId, t.key)} />
        </div>
      </button>
    </div>
  )

  const renderGrouped = <T,>(list: T[], keyOf: (item: T) => string, row: (item: T) => React.ReactNode) =>
    grouped
      ? groupByLabel(labels, list, keyOf).map((g) => (
          <section key={g.id} aria-label={g.name || 'Bez etykiety'}>
            <div className="pane-head" style={{ border: 0, minHeight: 28, padding: '8px 6px 2px' }}>
              {g.name || 'Bez etykiety'} ({g.items.length})
            </div>
            {g.items.map(row)}
          </section>
        ))
      : list.map(row)

  const localRow = (t: LocalTask) => (
    <button
      type="button"
      key={t.dir}
      className="list-item as-button"
      onContextMenu={labelMenu.onContextMenu(taskItemKey('local', t.key))}
      onClick={() =>
        setSelected({
          key: t.key,
          title: t.title,
          trackerId: 'local',
          trackerKind: 'local',
          status: t.stage,
          url: '',
          updated: t.updated,
          labels: [],
          description: `**Etap:** ${t.stage}\n\n**Następny krok:** ${t.next || '—'}\n\nPliki zadania: \`${t.dir}\``
        })
      }
      onDoubleClick={() => t.projectId === projectId && setEditing(t.key)}
    >
      <span className={`badge ${STAGE_COLOR[t.stage]}`}>{t.stage}</span>
      <div className="grow">
        <div className="ellipsis">
          {t.key} · {t.title} {changeOf(t) && <ChangedBadge />}
        </div>
        <div className="meta ellipsis">
          {projects.find((p) => p.id === t.projectId)?.name} · {ago(t.updated)}
        </div>
        <ItemLabels labels={labels} itemKey={taskItemKey('local', t.key)} />
      </div>
    </button>
  )

  return (
    <div className="view flush">
      <div className="split list-split" style={{ '--pane-width': `${sidePane.width}px` } as React.CSSProperties}>
        <div className="pane side" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="pane-head">
            <ListTodo size={14} /> <span className="grow">Zadania</span>
            <IconButton
              label="Nowe zadanie w trackerze"
              size="sm"
              onPress={() => setCreating(true)}
              isDisabled={!accounts.some((a) => a.hasSecret)}
            >
              <Plus />
            </IconButton>
            <IconButton label="Własne zadanie" size="sm" onPress={() => setOwn(true)}>
              <FilePlus2 />
            </IconButton>
            <IconButton label="Etykiety projektu" size="sm" onPress={() => setManaging(true)}>
              <Tag />
            </IconButton>
            <IconButton label="Odśwież" size="sm" onPress={() => void load()}>
              <RefreshCw />
            </IconButton>
          </div>
          <div style={{ padding: 10 }} className="col">
            <div className="row">
              <Search size={14} color="var(--muted)" />
              <Input
                className="grow"
                placeholder="Szukaj (/) — Enter szuka też w trackerze"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void searchTracker()}
              />
              {searching && <Spinner />}
            </div>
            <div className="row wrap" style={{ gap: 4 }}>
              <Button variant={filter === 'all' ? 'primary' : 'outline'} size="sm" onPress={() => setFilter('all')}>
                Wszystkie
              </Button>
              {accounts.map((a) => (
                <Button
                  key={a.id}
                  variant={filter === a.id ? 'primary' : 'outline'}
                  size="sm"
                  onPress={() => setFilter(a.id)}
                >
                  {a.name}
                </Button>
              ))}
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
            {accounts.length > 0 && (
              <div className="row">
                <Input
                  className="grow"
                  placeholder="Numer zadania, np. 2047, PROJ-12, org/repo#5"
                  value={lookup}
                  onChange={(e) => setLookup(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || !lookup.trim()) return
                    const acc = accounts.find((a) => a.id === filter) || accounts[0]
                    void attempt(async () => setSelected(await api.taskGet(acc.id, lookup.trim())))
                  }}
                />
              </div>
            )}
          </div>
          <div className="pane" style={{ flex: 1, padding: '0 6px 10px' }} data-tour="tasks-list">
            {archived.length > 0 && (
              <div className="row" style={{ padding: '4px 6px' }}>
                <Button variant="outline" size="sm" onPress={() => setShowArchive((v) => !v)}>
                  {showArchive ? 'Ukryj archiwum' : `Archiwum (${archived.length})`}
                </Button>
              </div>
            )}
            {showArchive && archived.map(localRow)}
            {local.length > 0 && (
              <>
                <div className="pane-head" style={{ border: 0, minHeight: 28, padding: '6px 6px 2px' }}>
                  W toku
                </div>
                {renderGrouped(
                  local.filter((t) => matchesLabel(labels, taskItemKey('local', t.key), labelFilter)),
                  (t) => taskItemKey('local', t.key),
                  localRow
                )}
                <div className="pane-head" style={{ border: 0, minHeight: 28, padding: '10px 6px 2px' }}>
                  Przypisane do mnie
                </div>
              </>
            )}
            {loading && (
              <div className="empty">
                <Spinner />
              </div>
            )}
            {error && (
              <div className="card flat small" style={{ color: 'var(--danger)', whiteSpace: 'pre-wrap' }}>
                {error}
              </div>
            )}
            {!loading && !accounts.length && (
              <Empty
                icon={<Inbox />}
                title="Połącz tracker"
                text="Jira, Redmine, GitHub, GitLab albo Linear — klucz API zostaje zaszyfrowany w systemowym magazynie haseł."
              >
                <Button onPress={() => setView('settings')}>
                  <Settings2 /> Ustawienia trackerów
                </Button>
                <Button variant="outline" onPress={() => setOwn(true)}>
                  <FilePlus2 /> Własne zadanie
                </Button>
              </Empty>
            )}
            {!!picked.length && (
              <div className="row pick-bar" style={{ gap: 6, padding: '4px 6px' }}>
                <span className="grow small">Zaznaczone: {picked.length}</span>
                <Button size="sm" onPress={() => void estimateAll()}>
                  Pobierz i wyceń
                </Button>
                <Button variant="outline" size="sm" onPress={() => setPicked([])}>
                  Odznacz
                </Button>
              </div>
            )}
            <StartQueue />
            {renderGrouped(shown, (t) => taskItemKey(t.trackerId, t.key), taskRow)}
            {found && (
              <>
                <div className="pane-head" style={{ border: 0, minHeight: 28, padding: '10px 6px 2px' }}>
                  W trackerze: „{query.trim()}” ({found.length})
                </div>
                {!found.length && (
                  <div className="tiny muted" style={{ padding: '2px 8px' }}>
                    Brak wyników w{' '}
                    {filter === 'all' ? 'połączonych trackerach' : accounts.find((a) => a.id === filter)?.name}.
                  </div>
                )}
                {found
                  .filter((t) => !shown.some((s) => s.trackerId === t.trackerId && s.key === t.key))
                  .map((t) => (
                    <button
                      type="button"
                      key={`found:${t.trackerId}:${t.key}`}
                      aria-label={`${t.key} ${t.title}`}
                      className={`list-item as-button ${selected?.key === t.key ? 'active' : ''}`}
                      onClick={() => setSelected(t)}
                      onDoubleClick={() => openInTracker(t)}
                    >
                      <div className="grow">
                        <div className="row" style={{ gap: 6 }}>
                          <code className="muted">{t.key}</code>
                          <span className="badge">{t.status}</span>
                          {t.assignee && <span className="tiny muted ellipsis">{t.assignee}</span>}
                        </div>
                        <div className="ellipsis" style={{ marginTop: 2 }}>
                          {t.title}
                        </div>
                        <div className="meta ellipsis">
                          {KIND_LABEL[t.trackerKind]} · {t.project} · {ago(t.updated)}
                        </div>
                      </div>
                    </button>
                  ))}
              </>
            )}
          </div>
        </div>
        <section className="pane" style={{ padding: '22px 28px' }} aria-label="Szczegóły" tabIndex={0}>
          {detail ? (
            <div className="col" style={{ gap: 14, maxWidth: 920 }}>
              <div className="row wrap">
                <span className="badge accent">{KIND_LABEL[detail.trackerKind]}</span>
                <code className="muted">{detail.key}</code>
                <span className="badge">{detail.status}</span>
                {detail.labels.map((l) => (
                  <span key={l} className="badge info">
                    {l}
                  </span>
                ))}
              </div>
              <div className="row wrap" style={{ gap: 6 }}>
                <span className="small muted">Etykiety:</span>
                {labelsOf(labels, taskItemKey(detail.trackerId, detail.key)).map((d) => (
                  <LabelBadge key={d.id} def={d} />
                ))}
                <LabelButton itemKey={taskItemKey(detail.trackerId, detail.key)} openAt={labelMenu.openAt} />
              </div>
              <h1>{detail.title}</h1>
              {shownChange && shownChange.key === detail.key && <ChangedBox change={shownChange} />}
              {projectId && [...local, ...archived].some((t) => t.key === detail.key && t.projectId === projectId) && (
                <TaskLifecycle
                  projectId={projectId}
                  taskKey={detail.key}
                  archived={archived.some((t) => t.key === detail.key && t.projectId === projectId)}
                  onChanged={() => {
                    setSelected(undefined)
                    void load()
                  }}
                />
              )}
              {projectId && detail.trackerKind === 'local' && local.some((t) => t.key === detail.key) && (
                <div className="row">
                  <EditLocalText
                    key={detail.key}
                    projectId={projectId}
                    task={detail}
                    open={editing === detail.key}
                    onOpenChange={(open) => setEditing(open ? detail.key : undefined)}
                    onSaved={(title) => {
                      setSelected(undefined)
                      void load()
                      useApp.getState().toast('ok', `${detail.key}: ${title}`)
                    }}
                  />
                </div>
              )}
              <TaskActions task={detail} onStart={() => setStarting(detail)} onChanged={refreshDetail} />
              <TaskStages task={detail} />
              <TaskDrafts task={detail} />
              <span className="muted small">
                {detail.assignee ? `Przypisane: ${detail.assignee}` : 'Nieprzypisane'} · aktualizacja{' '}
                {ago(detail.updated)}
              </span>
              <div className="card">
                <Markdown text={detail.description || '_Brak opisu._'} />
              </div>
              <TaskNotes task={detail} />
              <TaskTokens task={detail} />
              <TaskFiles task={detail} />
              {!!detail.comments?.length && (
                <div className="col">
                  <h3>Komentarze ({detail.comments.length})</h3>
                  {detail.comments.map((c) => (
                    <div key={`${c.date}|${c.author}|${c.body}`} className="card flat">
                      <div className="small muted" style={{ marginBottom: 6 }}>
                        <strong style={{ color: 'var(--fg)' }}>{c.author}</strong> · {ago(c.date)}
                      </div>
                      <Markdown text={c.body} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <Empty
              icon={<ListTodo />}
              title="Wybierz zadanie"
              text="Treść, komentarze i jednym kliknięciem: gałąź, plik zadania dla agenta i agent z gotowym poleceniem."
            />
          )}
        </section>
        <SideResizer pane={sidePane} />
      </div>
      {starting && <StartTask task={starting} onClose={() => setStarting(undefined)} />}
      {creating && (
        <NewTaskModal
          accounts={accounts}
          onClose={() => setCreating(false)}
          onCreated={(task, start) => {
            setCreating(false)
            setTasks((all) => [task, ...all.filter((t) => !(t.trackerId === task.trackerId && t.key === task.key))])
            setSelected(task)
            if (start) setStarting(task)
          }}
        />
      )}
      {labelMenu.menu}
      {managing && <LabelManager onClose={() => setManaging(false)} />}
      {own && <OwnTask onClose={() => setOwn(false)} onCreate={(t) => (setOwn(false), setStarting(t))} />}
    </div>
  )
}
