/*
 * This component displays agent sessions, workspaces, and their controls.
 * The renderer uses it as the main interface for starting, monitoring, and interacting with agents.
 * States are folded into a tab and a workspace by importance, what needs the person first. A terminal belongs to the
 * workspace of the longest matching project or worktree path. A task started before a rename stays in the former
 * project folder. A pane on screen in the focused window counts as seen, so done becomes idle. Helper terminals
 * (hidden, such as the bottom panel of the Code view) are not in the layout or the session list. Every session has a
 * place in the layout: new ones, also from the CLI and pipelines, join the tab of their workspace and closed ones
 * disappear. Splits are made like in tmux (a new shell in the pane's folder) and the Ctrl+B prefix shortcuts are
 * caught before they reach the terminal. The workspace bar goes repository, main copy and worktrees, sessions with
 * their state, and a shortcut cycles through the sessions that wait for the person, starting after the focused one.
 * Another view may ask for the new session dialog on a given folder (the Worktrees view does); the request waits until
 * the worktrees of every project are read, so the dialog opens on that tree. A chat pane can switch its agent and keep
 * the same thread; the next message includes a transcript of what was said. Archived sessions are not listed; the
 * button under the workspaces opens the archive in place of the panes (SessionArchive).
 */

import {
  ArrowRightLeft,
  BellRing,
  Bot,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Columns2,
  FileDiff,
  FolderGit2,
  GitBranch,
  History,
  Inbox,
  Keyboard,
  LayoutGrid,
  Maximize2,
  MessageSquare,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RefreshCw,
  Rows2,
  Send,
  Server,
  SquareTerminal,
  Trash2,
  X,
  AppWindow
} from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { nextWaiting } from '@shared/approval'
import { fitPermissionMode, startingMode, type PermissionMode } from '@shared/permission-mode'
import type { AgentId, DetectionExplain, Project, SessionKind, TerminalInfo, Worktree } from '@shared/types'
import { AgentMenu } from '../components/AgentDock'
import { ChatApproval, ChatComposer, ChatThread } from '../components/AgentChat'
import { PermissionModeSelect } from '../components/PermissionModePicker'
import { HerdrPanel } from '../components/HerdrPanel'
import {
  AgentOverview,
  byParkedUrgency,
  byUrgency,
  isWaiting,
  SessionPeek,
  useSessionPeek
} from '../components/AgentOverview'
import { SessionParkControls, SnoozeBadge, useNow } from '../components/SessionParkControls'
import { SessionStarts } from '../components/SessionStarts'
import { SeveralModels } from '../components/SeveralModels'
import { SessionGroupMenu, SessionGroups } from '../components/SessionGroups'
import { SessionNoteMark } from '../components/SessionNote'
import { SessionLabelBadge, SessionLabelFilter, SessionLabelMenu } from '../components/SessionLabels'
import { canMarkUnread, isUnread, releaseUnread, setUnread } from '../lib/unread'
import { activeLabel, isAway, isSettled, sortByParkThen } from '@shared/session-park'
import { byHand } from '@shared/session-order'
import { NameInput } from '../components/NameInput'
import { SideResizer, usePaneWidth } from '../components/SideResizer'
import { OrderItems, useSessionOrder } from '../components/SessionOrder'
import { ApprovalBar } from '../components/ApprovalBar'
import { SessionWarningBar, SessionWarningMark } from '../components/SessionWarnings'
import { PaneMessages } from '../components/PaneMessages'
import { AcpAgentSelect, AcpComposer, AcpPaneBody } from '../components/AcpPane'
import { AttentionInbox } from '../components/AttentionInbox'
import { LeftCount } from '../components/LeftSessions'
import { RemoveProjectButton } from '../components/RemoveProject'
import { Confirm } from '../components/Confirm'
import { ArchiveButton, SessionArchive } from '../components/SessionArchive'
import { SessionHistory } from '../components/SessionHistory'
import { TerminalBar } from '../components/TerminalBar'
import { useSessionDrop } from '../lib/session-drop'
import { TerminalView } from '../components/TerminalView'
import { PaneChanges } from '../components/PaneChanges'
import { ChatBookmarks } from '../components/ChatBookmarks'
import { ChatExport } from '../components/ChatExport'
import { ChatProjectMenu } from '../components/ChatProjectMenu'
import { PaneFolderRepair } from '../components/FolderRepair'
import { STATUS_LABEL, StateChip, type SessionStatus } from '../components/StateChip'
import { useMarkSeen } from '../lib/mark-seen'
import {
  nextBranch,
  norm,
  branchFrom,
  defaultChoice,
  freeBranch,
  plansOf,
  type ModelChoice,
  type SessionDraft,
  type SessionMode,
  type SessionPlan
} from '../lib/session-plan'
import { AGENT_NAMES, AgentAvatar, Empty, Modal, RefInput, Spinner } from '../components/ui'
import { Segmented } from '@skribly/ui/navigation'
import { api, isMac } from '../lib/api'
import { formatShortcut, PREFIX } from '../lib/shortcuts'
import { markOnboarding } from '../components/Onboarding'
import { CliUpdateButton, InstallButton, InstallDetails, useCliUpdates } from '../components/Install'
import { tr } from '../i18n/current'
import { attempt, useApp } from '../store/app'
import { chatStatus, markChatSeen, regenerateTitle, useChats, waitingChats, type Chat } from '../store/chats'
import { useArchive } from '../store/archive'
import { mayHandOver } from '../store/hand-over'
import { anyPending, isAgent, openSession, tellFailed, useSessionStarts, type Placement } from '../store/session-starts'
import { pruneRecent, stepRecent, touchRecent } from '@shared/recent-sessions'
import { activeProjects } from '@shared/project-archive'
import { leaves, useLayout, type Dir, type Node, type PaneRef, type TabLayout } from '../store/layout'
import { Button, IconButton, ToggleButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { Checkbox, Input, Select } from '@skribly/ui/forms'

const focusOnMount = (el: HTMLElement | null) => {
  el?.focus()
}

const PRIORITY: SessionStatus[] = ['blocked', 'failed', 'done', 'working', 'starting', 'idle', 'exited']

const roll = (states: SessionStatus[]): SessionStatus | undefined => PRIORITY.find((s) => states.includes(s))
const kindOf = (t: TerminalInfo): SessionKind => t.agent || t.kind

function useWorkspaces(projects: Project[], worktrees: Record<string, Worktree[]>) {
  return useMemo(() => {
    const roots: Array<{ key: string; project: Project; worktree?: Worktree }> = []
    for (const p of projects) {
      roots.push({ key: norm(p.path), project: p })
      for (const w of worktrees[p.id] || []) if (!w.main) roots.push({ key: norm(w.path), project: p, worktree: w })
    }
    roots.sort((a, b) => b.key.length - a.key.length)
    const of = (cwd: string) => {
      const c = norm(cwd)
      return roots.find((r) => c === r.key || c.startsWith(r.key + '/'))?.key || c
    }
    return { roots, of }
  }, [projects, worktrees])
}

const MODE_KEY = 'skribly.newSession.mode'

const usualMode = (): SessionMode => {
  const saved = localStorage.getItem(MODE_KEY)
  return saved === 'terminal' || saved === 'acp' ? saved : 'chat'
}

function NewSession({
  initial,
  placement,
  worktrees,
  onClose
}: {
  initial?: SessionKind
  placement?: Placement
  worktrees: Record<string, Worktree[]>
  onClose: () => void
}) {
  const { agents, projects, projectId, settings } = useApp()
  const updates = useCliUpdates()
  const layout = useLayout()
  const [kind, setKind] = useState<SessionKind>(initial || agents.find((a) => a.installed)?.id || 'shell')
  const [pickedMode, setMode] = useState<SessionMode>(usualMode)
  const [acpAgent, setAcpAgent] = useState('')
  const placementProject = placement?.ws
    ? projects.find(
        (p) => placement.ws === norm(p.path) || (worktrees[p.id] || []).some((w) => norm(w.path) === placement.ws)
      )
    : undefined
  const [project, setProject] = useState(placementProject?.id || projectId || activeProjects(projects)[0]?.id)
  const wts = (worktrees[project || ''] || []).filter((w) => !w.main)
  const [where, setWhere] = useState<string>(
    placement?.ws && placementProject && placement.ws !== norm(placementProject.path) ? placement.ws : 'main'
  )
  const [branch, setBranch] = useState('')
  const [machine, setMachine] = useState('')
  const [name, setName] = useState('')
  const [prompt, setPrompt] = useState('')
  const [pickedPermission, setPermissionMode] = useState<PermissionMode>()
  const [busy, setBusy] = useState(false)
  const [several, setSeveral] = useState(false)
  const [choices, setChoices] = useState<ModelChoice[]>([])
  const [allAgents, setAllAgents] = useState(() => agents.some((a) => a.id === initial && !a.installed))
  const promptField = useRef<HTMLTextAreaElement>(null)
  const proposed = useRef({ branch: '', from: '' })
  const going = useRef(false)
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])
  const info = agents.find((a) => a.id === kind)
  const mode = pickedMode === 'chat' && info?.headless === false ? 'terminal' : pickedMode
  const offer = info && info.installed ? updates[info.id] : undefined
  const proj = projects.find((p) => p.id === project)
  const permissionMode = fitPermissionMode(
    pickedPermission ?? proj?.config.defaultPermissionMode ?? startingMode(kind),
    kind
  )

  const agentKind = isAgent(kind)
  const multi = several && agentKind && mode !== 'acp'
  const treeName = branch.trim() || branchFrom(prompt)
  const present = agents.filter((a) => a.installed)
  const absent = agents.filter((a) => !a.installed)
  const unfolded = allAgents || !present.length
  const takePart = (on: boolean) => {
    setSeveral(on)
    if (!on && choices.length) setKind(choices[0].agent)
    setChoices(on && info?.installed ? [defaultChoice(info.id)] : [])
  }
  const pick = (id: AgentId | 'shell') => {
    setKind(id)
    if (kind.startsWith('custom:')) setMode(machine ? 'terminal' : usualMode())
    if (!several || mode === 'acp' || !agents.some((a) => a.id === id && a.installed)) return
    const agent = id as AgentId
    setChoices((now) =>
      !now.some((c) => c.agent === agent)
        ? [...now, defaultChoice(agent)]
        : multi
          ? now.filter((c) => c.agent !== agent)
          : now
    )
  }
  const addProject = () =>
    attempt(async () => {
      const added = await api.projectAdd()
      if (!added) return
      await useApp.getState().refreshProjects()
      setProject(added.id)
    })
  const draftOf = (): SessionDraft => {
    if (!proj) throw new Error('Wybierz projekt.')
    if (mode === 'acp' && !acpAgent) throw new Error('Wybierz agenta')
    const wt = wts.find((w) => norm(w.path) === where)
    return {
      kind,
      mode,
      projectId: proj.id,
      tree:
        multi || where === 'new'
          ? { branch: treeName, base: proj.config.baseBranch }
          : wt
            ? { path: wt.path, branch: wt.branch }
            : { path: proj.path },
      machine: multi ? '' : machine,
      name: name.trim(),
      prompt,
      permissionMode,
      acpAgent
    }
  }

  const nameOk = !name || /^[a-z][a-z0-9_-]{0,31}$/.test(name)
  const missing = !proj
    ? 'Wybierz projekt.'
    : !multi && agentKind && !info?.installed
      ? 'Wybierz zainstalowanego agenta.'
      : multi && !choices.length
        ? 'Wybierz agentów, którzy mają dostać wiadomość.'
        : multi && !prompt.trim()
          ? 'Wpisz wiadomość dla agentów.'
          : (multi || where === 'new') && !treeName
            ? 'Wpisz nazwę gałęzi nowego worktree.'
            : !nameOk
              ? 'Popraw nazwę sesji: małe litery, cyfry, „-” i „_”, zaczyna się od litery, do 32 znaków.'
              : ''

  const start = (behind = false) => {
    if (going.current) return
    if (missing) return useApp.getState().toast('info', missing)
    going.current = true
    setBusy(true)
    void attempt(async () => {
      try {
        const draft = draftOf()
        const branches = async (): Promise<string[]> => {
          const { local, remote } = await api.gitBranches(draft.projectId, true)
          return [
            ...local,
            ...remote,
            ...useSessionStarts.getState().starts.flatMap(({ plan }) => plan.tree.branch ?? [])
          ]
        }
        const { tree } = draft
        if (!branch.trim() && !('path' in tree)) tree.branch = freeBranch(tree.branch, await branches())
        const plans = multi ? plansOf(draft, choices, await branches()) : [draft]
        if ((mode === 'acp' || kind !== 'shell') && !(await mayHandOver(prompt))) return
        const { add, forget } = useSessionStarts.getState()
        const clear = async () => {
          setPrompt('')
          setName('')
          promptField.current?.focus()
          if (!multi && where !== 'new') return
          const from = proposed.current.branch === branch ? proposed.current.from : branch
          const next = nextBranch(from, [...(await branches().catch(() => [])), branch])
          proposed.current = { branch: next, from }
          setBranch(next)
        }
        if (behind) {
          void add(plans, placement).then(tellFailed)
          return await clear()
        }
        if (plans.length === 1) {
          layout.setWorkspace(await openSession(plans[0], placement))
          if (open.current) onClose()
          return
        }
        const done = await add(plans, placement)
        const failed = done.filter((s) => s.state === 'failed')
        const first = done.find((s) => s.ws)?.ws
        if (!first && open.current) {
          const ids = new Set(done.map((s) => s.id))
          forget((s) => ids.has(s.id))
          throw new Error(failed[0]?.error)
        }
        tellFailed(failed)
        if (first) layout.setWorkspace(first)
        if (!open.current) return
        if (failed.length) return await clear()
        onClose()
      } finally {
        going.current = false
        setBusy(false)
      }
    })
  }

  const edit = (plan: SessionPlan): boolean => {
    if (prompt.trim()) {
      useApp.getState().toast('info', 'Najpierw wyślij albo wyczyść wiadomość, którą teraz piszesz.')
      return false
    }
    const { tree } = plan
    const main = projects.find((p) => p.id === plan.projectId)?.path
    setKind(plan.kind)
    setMode(plan.mode)
    setProject(plan.projectId)
    setWhere(!('path' in tree) ? 'new' : tree.path === main ? 'main' : norm(tree.path))
    setBranch('path' in tree ? '' : tree.branch)
    setMachine(plan.machine)
    setName(plan.name)
    setPrompt(plan.prompt)
    setPermissionMode(plan.permissionMode)
    setAcpAgent(plan.acpAgent)
    setSeveral(Boolean(plan.choice))
    setChoices(plan.choice ? [plan.choice] : [])
    promptField.current?.focus()
    return true
  }

  const agentCard = (id: AgentId | 'shell') => {
    const a = agents.find((x) => x.id === id)
    const on = multi && a?.installed ? choices.some((c) => c.agent === id) : kind === id
    return (
      <button
        key={id}
        className={`card hover ${on ? 'active' : ''} ${id === 'shell' || a?.installed ? '' : 'start-off'}`}
        aria-pressed={on}
        style={{ padding: 9, textAlign: 'start' }}
        onClick={() => pick(id)}
      >
        <div className="row">
          <AgentAvatar id={id} />
          <div className="grow">
            <div style={{ fontWeight: 600 }} className="ellipsis">
              {AGENT_NAMES[id]}
            </div>
            <div className="tiny muted ellipsis">
              {id === 'shell'
                ? 'zwykła powłoka'
                : a?.installed
                  ? updates[a.id]
                    ? `${a.version || tr('zainstalowany')} · ${tr(`dostępna ${updates[a.id]?.latest}`)}`
                    : a.version || tr('zainstalowany')
                  : 'brak'}
            </div>
          </div>
        </div>
      </button>
    )
  }

  return (
    <Modal
      wide
      title="Nowa sesja"
      onClose={onClose}
      footer={
        <>
          <span className="small muted grow start-hint" aria-live="polite">
            {missing ||
              `${tr(
                `Enter w polu wiadomości uruchamia, ${formatShortcut('mod+enter')} uruchamia w tle i zostawia okno na następną.`
              )} ${tr('Agenci w osobnych worktree nie wchodzą sobie w drogę.')}`}
          </span>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button variant="outline" isDisabled={busy || Boolean(missing)} onPress={() => start(true)}>
            Uruchom w tle
          </Button>
          <Button isDisabled={busy || Boolean(missing)} onPress={() => start()}>
            {busy ? <Spinner /> : null} {multi && choices.length > 1 ? `Uruchom sesje: ${choices.length}` : 'Uruchom'}
          </Button>
        </>
      }
    >
      <div className="start-dialog">
        {!proj && (
          <div className="card flat small row wrap">
            <span className="grow">Agent pracuje w folderze projektu. Dodaj folder z kodem, żeby zacząć.</span>
            <Button size="sm" onPress={() => void addProject()}>
              <FolderPlus /> Dodaj projekt
            </Button>
          </div>
        )}
        <Checkbox
          className="start-several"
          isSelected={multi}
          isDisabled={!agentKind || mode === 'acp'}
          onChange={takePart}
        >
          Wyślij to samo zadanie do kilku agentów
        </Checkbox>
        <div className="start-agents">
          {[...present.map((a) => a.id), 'shell' as const].map(agentCard)}
          {(settings?.customAgents || []).map((c) => {
            const id = `custom:${c.id}` as const
            return (
              <button
                key={id}
                className={`card hover ${kind === id ? 'active' : ''}`}
                aria-pressed={kind === id}
                style={{ padding: 9, textAlign: 'start' }}
                onClick={() => (setKind(id), setMode('terminal'))}
              >
                <div className="row">
                  <AgentAvatar id={id} color={c.color} />
                  <div className="grow">
                    <div style={{ fontWeight: 600 }} className="ellipsis">
                      {c.name}
                    </div>
                    <div className="tiny muted ellipsis">{c.command}</div>
                  </div>
                </div>
              </button>
            )
          })}
          {unfolded && absent.map((a) => agentCard(a.id))}
        </div>
        {present.length > 0 && absent.length > 0 && (
          <div>
            <Button variant="ghost" size="sm" aria-expanded={unfolded} onPress={() => setAllAgents((v) => !v)}>
              {unfolded ? <ChevronDown /> : <ChevronRight />}{' '}
              {unfolded ? 'Ukryj niezainstalowanych agentów' : `Pokaż niezainstalowanych agentów: ${absent.length}`}
            </Button>
          </div>
        )}
        <div className="start-fields">
          <Select
            label="Projekt"
            items={activeProjects(projects, project).map((p) => ({ id: p.id, label: p.name }))}
            selectedKey={project}
            onSelectionChange={(k) => (setProject(String(k)), setWhere('main'))}
          />
          <Select
            label="Kopia robocza"
            items={
              multi
                ? [{ id: 'new', label: 'Nowy worktree dla każdego agenta' }]
                : [
                    { id: 'main', label: proj ? `Główna (${proj.path.split(/[\\/]/).pop()})` : 'Główna' },
                    ...wts.map((w) => ({ id: norm(w.path), label: `⑂ ${w.branch}` })),
                    { id: 'new', label: '+ Nowy worktree…' }
                  ]
            }
            selectedKey={multi ? 'new' : where}
            isDisabled={multi}
            onSelectionChange={(k) => setWhere(String(k))}
          />
          <Select
            label="Maszyna"
            items={[
              { id: '', label: 'Ten komputer' },
              ...(settings?.machines || []).map((m) => ({ id: m.id, label: `${m.label} (${m.host})` }))
            ]}
            selectedKey={multi ? '' : machine}
            isDisabled={multi}
            onSelectionChange={(k) => (setMachine(String(k)), k && setMode('terminal'))}
          />
        </div>
        {(multi || where === 'new') && (
          <label className="field">
            <span>Gałąź nowego worktree (powstanie z {proj?.config.baseBranch || 'HEAD'})</span>
            <RefInput
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder={treeName || 'np. feature/WEB-142-ulubione'}
              ref={multi ? undefined : focusOnMount}
            />
          </label>
        )}
        <div className="start-fields">
          <label className="field">
            <span>Nazwa dla CLI i innych agentów</span>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value.toLowerCase())}
              placeholder="np. reviewer"
              style={{ borderColor: nameOk ? undefined : 'var(--danger)' }}
            />
          </label>
          <div className="field start-mode">
            <span>Tryb</span>
            <Segmented
              label="Tryb"
              size="sm"
              isDisabled={kind === 'shell'}
              value={kind === 'shell' ? 'terminal' : mode}
              onChange={(next) => (setMode(next), localStorage.setItem(MODE_KEY, next))}
              options={[
                {
                  value: 'terminal',
                  label: (
                    <>
                      <SquareTerminal /> Terminal
                    </>
                  )
                },
                {
                  value: 'chat',
                  label: (
                    <>
                      <MessageSquare /> Czat
                    </>
                  )
                },
                { value: 'acp', label: <>ACP</> }
              ]}
            />
          </div>
          <div className="start-extra">
            {kind !== 'shell' && mode === 'acp' && <AcpAgentSelect value={acpAgent} onChange={setAcpAgent} />}
            {kind !== 'shell' && mode === 'chat' && (
              <label className="field" htmlFor="start-permission-mode">
                <span>Tryb uprawnień</span>
                <PermissionModeSelect
                  id="start-permission-mode"
                  value={permissionMode}
                  agent={kind}
                  onChange={setPermissionMode}
                />
              </label>
            )}
            {info && offer && mode !== 'acp' && (
              <div className="row start-offer">
                <CliUpdateButton id={info.id} name={info.name} update={offer} />
              </div>
            )}
          </div>
        </div>
        {multi && (
          <SeveralModels
            cwd={proj?.path}
            chosen={choices}
            branches={treeName && proj ? plansOf(draftOf(), choices, []).map((p) => p.tree.branch ?? '') : []}
            onChange={setChoices}
          />
        )}
        {info && !info.installed && !multi ? null : (
          <label className={`field ${kind === 'shell' ? 'start-hidden' : ''}`}>
            <span>{multi ? 'Pierwsza wiadomość dla każdego agenta' : 'Pierwsza wiadomość (opcjonalnie)'}</span>
            <textarea
              ref={promptField}
              className="sk-textarea"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
                e.preventDefault()
                start(e.metaKey || e.ctrlKey)
              }}
              placeholder="np. /task PROJ-142 albo „Przejrzyj moduł płatności i zaproponuj testy”"
            />
          </label>
        )}
        {info && !info.installed && (
          <div className="card flat small start-install">
            <div className="row wrap" style={{ gap: 8 }}>
              <span className="grow">{info.name} nie jest jeszcze zainstalowany.</span>
              <InstallButton tool={info.id} small label={`Zainstaluj ${info.name}`} />
              <Button variant="ghost" size="sm" onPress={() => void api.openExternal(info.docs)}>
                Dokumentacja
              </Button>
            </div>
            <InstallDetails tool={info.id} command={info.install} />
          </div>
        )}
        <SessionStarts onEdit={edit} />
      </div>
    </Modal>
  )
}

function NewWorktree({
  project,
  onClose,
  onDone
}: {
  project: Project
  onClose: () => void
  onDone: (wt: Worktree) => void
}) {
  const [branch, setBranch] = useState('')
  const [base, setBase] = useState(project.config.baseBranch || '')
  const create = () =>
    attempt(async () => {
      const wt = await api.worktreeCreate({
        projectId: project.id,
        branch: branch.trim(),
        base: base.trim() || undefined
      })
      onDone(wt)
      onClose()
    }, 'Worktree gotowy — osobna kopia robocza, w której agent nie przeszkadza innym.')
  return (
    <Modal
      title={`Nowy worktree · ${project.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!branch.trim()} onPress={() => void create()}>
            <FolderGit2 /> Utwórz
          </Button>
        </>
      }
    >
      <p className="muted">
        Osobny katalog z tą samą historią gita. Istniejąca gałąź zostanie w nim pobrana, nowa — utworzona z gałęzi
        bazowej. Usunięcie worktree nigdy nie kasuje gałęzi.
      </p>
      <label className="field">
        <span>Gałąź</span>
        <RefInput
          value={branch}
          onChange={(e) => setBranch(e.target.value)}
          placeholder="feature/WEB-142-ulubione"
          ref={focusOnMount}
          onKeyDown={(e) => e.key === 'Enter' && branch.trim() && void create()}
        />
      </label>
      <label className="field">
        <span>Baza (dla nowej gałęzi)</span>
        <Input value={base} onChange={(e) => setBase(e.target.value)} placeholder="main" />
      </label>
    </Modal>
  )
}

function Handoff({ source, onClose }: { source: TerminalInfo; onClose: () => void }) {
  const { agents, refreshTerminals } = useApp()
  const place = useLayout((s) => s.place)
  const locate = useLayout((s) => s.locate)
  const [target, setTarget] = useState<AgentId>(
    agents.find((a) => a.installed && a.id !== kindOf(source))?.id || 'claude'
  )
  const [asked, setAsked] = useState(false)
  const [taskBase, setTaskBase] = useState('.skribly')
  useEffect(() => {
    if (!source.taskKey) return
    void api
      .localTasks(source.projectId)
      .then((list) => {
        const dir = list.find((t) => t.key === source.taskKey)?.dir || ''
        if (/[\\/]\.skryba[\\/]tasks[\\/]/.test(dir)) setTaskBase('.skryba')
        return dir
      })
      .catch(() => undefined)
  }, [source.taskKey, source.projectId])
  const file = source.taskKey
    ? `${taskBase}/tasks/${source.taskKey.replace(/[^\w.-]+/g, '-')}/STATE.md`
    : '.skribly/handoff.md'
  return (
    <Modal title="Przekaż pracę innemu agentowi" onClose={onClose}>
      <p className="muted">
        Agent zapisuje stan pracy w pliku, a nowy agent zaczyna od tego pliku i <code>git diff</code> — bez
        przepisywania rozmowy, więc bez tokenów na transkrypt.
      </p>
      <div className="card flat col">
        <strong>1. Poproś obecnego agenta o zapis stanu</strong>
        <span className="small muted">
          Wyśle do „{source.title}”: zapisz w {file}, co zrobione, co dalej i otwarte pytania.
        </span>
        <div>
          <Button
            variant="outline"
            size="sm"
            isDisabled={source.kind === 'shell' || source.status === 'exited'}
            onPress={() =>
              void attempt(
                async () => (
                  await api.termBroadcast(
                    [source.id],
                    `Zapisz w ${file} stan pracy, żeby inny agent mógł ją przejąć: co jest zrobione, następny krok, decyzje i otwarte pytania. Tylko zapis pliku, nic więcej.`
                  ),
                  setAsked(true)
                ),
                'Wysłano prośbę o zapis stanu.'
              )
            }
          >
            Wyślij prośbę
          </Button>
        </div>
      </div>
      <div className="card flat col">
        <strong>2. Uruchom następnego agenta obok</strong>
        <div className="row wrap">
          {agents
            .filter((a) => a.installed)
            .map((a) => (
              <Button
                key={a.id}
                variant={target === a.id ? 'primary' : 'outline'}
                size="sm"
                onPress={() => setTarget(a.id)}
              >
                <AgentAvatar id={a.id} size={16} /> {a.name}
              </Button>
            ))}
        </div>
        <div>
          <Button
            size="sm"
            onPress={() =>
              void attempt(async () => {
                const t = await api.termCreate({
                  kind: target,
                  cwd: source.cwd,
                  projectId: source.projectId,
                  taskKey: source.taskKey,
                  worktree: source.worktree,
                  title: `${source.taskKey ? source.taskKey + ' · ' : ''}${AGENT_NAMES[target]} (przejęcie)`,
                  prompt: `Przejmujesz pracę po innym agencie. Przeczytaj ${file}${source.taskKey ? ' i TASK.md obok' : ''}, potem git status i git diff. Podsumuj w 3 punktach stan i kontynuuj od następnego kroku.`
                })
                const tab = locate(source.id)
                if (tab)
                  place({ type: 'term', id: t.id }, tab.workspace, { tabId: tab.id, target: source.id, dir: 'row' })
                await refreshTerminals()
                onClose()
              })
            }
          >
            <ArrowRightLeft /> Uruchom {AGENT_NAMES[target]}
          </Button>
          {!asked && source.kind !== 'shell' && (
            <span className="small muted" style={{ marginInlineStart: 8 }}>
              najlepiej po kroku 1
            </span>
          )}
        </div>
      </div>
    </Modal>
  )
}

function Explain({ id, onClose }: { id: string; onClose: () => void }) {
  const [data, setData] = useState<DetectionExplain>()
  useEffect(() => {
    void api
      .termExplain(id)
      .then(setData)
      .catch((e) => useApp.getState().toast('error', (e as Error).message))
  }, [id])
  return (
    <Modal wide title="Dlaczego taki stan?" onClose={onClose}>
      {!data ? (
        <Spinner />
      ) : (
        <>
          <div className="row wrap">
            <StateChip status={data.status} />
            {data.agent && (
              <span className="badge">
                <AgentAvatar id={data.agent} size={14} /> {AGENT_NAMES[data.agent]}
              </span>
            )}
            <span className="badge">
              źródło:{' '}
              {data.source === 'manifest'
                ? 'wzorzec ekranu agenta'
                : data.source === 'activity'
                  ? 'ruch na wyjściu'
                  : data.source === 'exit'
                    ? 'proces zakończony'
                    : 'brak'}
            </span>
            {data.process && <span className="badge">proces: {data.process}</span>}
          </div>
          {data.rule && (
            <div className="small">
              Reguła: <code>{data.rule}</code>
            </div>
          )}
          <div className="output-box" style={{ maxHeight: 360 }}>
            {data.screen.join('\n') || '(pusty ekran)'}
          </div>
          <p className="muted small">
            Skribly czyta dolną część ekranu terminala i porównuje ją z wzorcami znanych agentów (pytania o zgodę, „esc
            to interrupt” itp.). Bez wtyczek i hooków w agencie.
          </p>
        </>
      )}
    </Modal>
  )
}

const KEYS: Array<[string, string]> = [
  [`${PREFIX}, v`, 'podziel w prawo (nowa powłoka)'],
  [`${PREFIX}, -`, 'podziel w dół (nowa powłoka)'],
  [`${PREFIX}, a`, 'nowa sesja agenta obok'],
  [`${PREFIX}, c`, 'nowa karta'],
  [`${PREFIX}, n / p`, 'następna / poprzednia karta'],
  [`${PREFIX}, 1…9`, 'karta o numerze'],
  [`${PREFIX}, ← → ↑ ↓`, 'fokus na sąsiedni panel'],
  [`${PREFIX}, z`, 'powiększ / przywróć panel'],
  [`${PREFIX}, x`, 'zamknij panel'],
  [`${PREFIX}, w`, 'następny obszar roboczy'],
  [`${PREFIX}, b`, 'pokaż / ukryj pasek obszarów'],
  [`${PREFIX}, o`, 'podgląd wszystkich agentów'],
  [`${PREFIX}, i`, 'skrzynka: sesje, które czekają na Ciebie'],
  [`${PREFIX}, u`, 'oznacz sesję jako nieobejrzaną albo obejrzaną'],
  [`${PREFIX}, j`, 'następny agent, który na Ciebie czeka'],
  [`${PREFIX}, d`, 'następny panel, który czeka na decyzję'],
  [`${PREFIX}, h`, 'historia sesji i wznowienie'],
  [`${PREFIX}, ?`, 'ta ściąga'],
  ...(isMac
    ? ([
        [`${formatShortcut('mod+d')} / ${formatShortcut('mod+shift+d')}`, 'podziel w prawo / w dół'],
        [formatShortcut('mod+t'), 'nowa karta']
      ] as Array<[string, string]>)
    : [])
]

interface PaneProps {
  pane: PaneRef
  tab: TabLayout
  visible: boolean
  selected: boolean
  onSelect: () => void
  onSplit: (dir: Dir) => void
  onClose: () => void
  onHandoff: (t: TerminalInfo) => void
  onExplain: (id: string) => void
}

function TermPane({
  t,
  tab,
  visible,
  selected,
  onSelect,
  onSplit,
  onClose,
  onHandoff,
  onExplain
}: PaneProps & { t: TerminalInfo }) {
  const focus = useLayout((s) => s.focus)
  const zoom = useLayout((s) => s.zoom)
  const projects = useApp((s) => s.projects)
  const machines = useApp((s) => s.settings?.machines)
  const [renaming, setRenaming] = useState(false)
  const [showChanges, setShowChanges] = useState(false)
  const focused = tab.focused === t.id
  const kind = kindOf(t)

  useMarkSeen(t, visible)

  const project = projects.find((p) => p.id === t.projectId)
  return (
    <div
      className={`agent-pane s-${t.status} ${focused ? 'focused' : ''} ${selected ? 'selected' : ''}`}
      role="presentation"
      onMouseDown={() => (releaseUnread(t.id), focus(tab.id, t.id))}
    >
      <div className="agent-head">
        <Checkbox
          className="check-bare"
          isSelected={selected}
          onChange={onSelect}
          aria-label="Zaznacz do wysłania polecenia"
        >
          {null}
        </Checkbox>
        <AgentAvatar id={kind} />
        {renaming ? (
          <NameInput
            value={t.title}
            label="Nazwa sesji"
            onSave={(name) => void attempt(() => api.termRename(t.id, name))}
            onClose={() => setRenaming(false)}
          />
        ) : (
          <span
            className="title ellipsis"
            onDoubleClick={() => setRenaming(true)}
            title="Kliknij dwukrotnie, żeby zmienić nazwę"
          >
            {t.title}
          </span>
        )}
        {t.name && (
          <span className="badge accent" title="Nazwa dla CLI: skribly agent prompt …">
            @{t.name}
          </span>
        )}
        {t.worktree && (
          <span className="badge" title="Osobny worktree">
            <GitBranch /> {t.worktree}
          </span>
        )}
        {t.machine && (
          <span className="badge info">
            <Server /> {machines?.find((m) => m.id === t.machine)?.label || t.machine}
          </span>
        )}
        {t.restored && (
          <span className="badge" title="Odtworzone po restarcie">
            wznowiony
          </span>
        )}
        {t.cwdMissing && (
          <span
            className="badge warn"
            title="Folder roboczy tego panelu już nie istnieje, więc panel wystartował w folderze domowym."
          >
            brak folderu
          </span>
        )}
        {!t.worktree && project && (
          <span className="badge ellipsis" style={{ maxWidth: 140 }}>
            {project.name}
          </span>
        )}
        <button className="state-btn" onClick={() => onExplain(t.id)} title="Dlaczego taki stan?">
          <StateChip status={t.status} />
        </button>
        <span className="grow" />
        {t.kind !== 'shell' && (
          <IconButton label="Przekaż pracę innemu agentowi" size="sm" onPress={() => onHandoff(t)}>
            <ArrowRightLeft />
          </IconButton>
        )}
        <IconButton
          label={showChanges ? 'Ukryj zmiany obok panelu' : 'Pokaż zmiany obok panelu'}
          size="sm"
          onPress={() => setShowChanges((v) => !v)}
        >
          <FileDiff />
        </IconButton>
        <IconButton
          label="Otwórz w osobnym oknie"
          size="sm"
          onPress={() => void attempt(() => api.sessionWindow(t.id, true))}
        >
          <AppWindow />
        </IconButton>
        <IconButton label="Nowa sesja w prawo" size="sm" onPress={() => onSplit('row')}>
          <Columns2 />
        </IconButton>
        <IconButton label="Nowa sesja w dół" size="sm" onPress={() => onSplit('col')}>
          <Rows2 />
        </IconButton>
        <IconButton
          label={tab.zoomed === t.id ? `Przywróć (${PREFIX} z)` : `Powiększ (${PREFIX} z)`}
          size="sm"
          onPress={() => zoom(tab.id, t.id)}
        >
          {tab.zoomed === t.id ? <Minimize2 /> : <Maximize2 />}
        </IconButton>
        <IconButton label={`Zamknij (${PREFIX} x)`} size="sm" onPress={onClose}>
          <X />
        </IconButton>
      </div>
      <PaneFolderRepair t={t} />
      <div className="pane-body">
        {t.acp ? (
          <AcpPaneBody t={t} />
        ) : (
          <TerminalView key={t.startedAt} id={t.id} onFocus={() => focus(tab.id, t.id)} />
        )}
        {showChanges && <PaneChanges id={t.id} status={t.status} visible={visible} />}
      </div>
      <PaneMessages t={t} />
      <SessionWarningBar id={t.id} />
      <ApprovalBar t={t} />
      {t.acp && <AcpComposer t={t} />}
      {t.agent && t.status !== 'exited' && <TerminalBar t={t} />}
    </div>
  )
}

function ChatPane({
  chat,
  tab,
  visible,
  onClose
}: {
  chat: Chat
  tab: TabLayout
  visible: boolean
  onClose: () => void
}) {
  const focus = useLayout((s) => s.focus)
  const zoom = useLayout((s) => s.zoom)
  const settings = useApp((s) => s.settings)
  const [showChanges, setShowChanges] = useState(false)
  useEffect(() => {
    if (!visible || !chat.unseen) return
    const mark = () => document.hasFocus() && markChatSeen(chat.id)
    mark()
    window.addEventListener('focus', mark)
    return () => window.removeEventListener('focus', mark)
  }, [visible, chat.unseen, chat.id])
  return (
    <div
      className={`agent-pane ${tab.focused === chat.id ? 'focused' : ''} ${chat.busy ? 's-working' : ''}`}
      role="presentation"
      onMouseDown={() => focus(tab.id, chat.id)}
    >
      <div className="agent-head">
        <AgentMenu
          agent={chat.agent}
          disabled={chat.busy}
          onPick={(agent) => {
            if (chat.busy) return useApp.getState().toast('info', 'Poczekaj, aż agent skończy odpowiedź.')
            useChats.getState().switchAgent(chat.id, agent)
          }}
        />
        <span className="title ellipsis">{chat.title}</span>
        {settings?.shortText && chat.messages.some((m) => m.role === 'user') ? (
          <IconButton
            label="Utwórz tytuł ponownie"
            size="sm"
            onPress={() =>
              void regenerateTitle(chat.id).then((ok) => {
                if (!ok) useApp.getState().toast('info', tr('Nie udało się utworzyć tytułu.'))
                return undefined
              })
            }
          >
            <RefreshCw />
          </IconButton>
        ) : null}
        <span className="badge">
          <MessageSquare /> Czat
        </span>
        <StateChip status={chatStatus(chat)} />
        <span className="grow" />
        <IconButton
          label={showChanges ? 'Ukryj zmiany obok panelu' : 'Pokaż zmiany obok panelu'}
          size="sm"
          onPress={() => setShowChanges((v) => !v)}
        >
          <FileDiff />
        </IconButton>
        <ChatBookmarks chat={chat} />
        <ChatExport chat={chat} />
        <ChatProjectMenu chat={chat} />
        <IconButton label="Powiększ" size="sm" onPress={() => zoom(tab.id, chat.id)}>
          {tab.zoomed === chat.id ? <Minimize2 /> : <Maximize2 />}
        </IconButton>
        <IconButton label="Zamknij" size="sm" onPress={onClose}>
          <X />
        </IconButton>
      </div>
      <div className="pane-body">
        <div className="chat-main">
          <ChatThread chat={chat} />
        </div>
        {showChanges && <PaneChanges folder={chat.cwd} status={chatStatus(chat)} visible={visible} />}
      </div>
      <ChatApproval chat={chat} />
      <ChatComposer key={chat.id} chat={chat} />
    </div>
  )
}

function SplitView({
  node,
  path,
  tab,
  render
}: {
  node: Node
  path: number[]
  tab: TabLayout
  render: (p: PaneRef) => React.ReactNode
}) {
  const resize = useLayout((s) => s.resize)
  const box = useRef<HTMLDivElement>(null)
  if (node.type === 'leaf') return <>{render(node.pane)}</>
  const drag = (i: number) => (e: React.MouseEvent) => {
    e.preventDefault()
    const el = box.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const total = node.dir === 'row' ? rect.width : rect.height
    const start = node.dir === 'row' ? e.clientX : e.clientY
    const initial = [...node.sizes]
    const move = (ev: MouseEvent) => {
      const delta = ((node.dir === 'row' ? ev.clientX : ev.clientY) - start) / total
      const pair = initial[i] + initial[i + 1]
      const a = Math.min(pair - 0.08, Math.max(0.08, initial[i] + delta))
      const sizes = [...initial]
      sizes[i] = a
      sizes[i + 1] = pair - a
      resize(tab.id, path, sizes)
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      document.body.classList.remove('resizing')
    }
    document.body.classList.add('resizing')
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }
  return (
    <div ref={box} className={`split-node ${node.dir}`}>
      {node.children.map((child, i) => (
        <Fragment key={i}>
          <div className="split-cell" style={{ flex: `${node.sizes[i]} 1 0` }}>
            <SplitView node={child} path={[...path, i]} tab={tab} render={render} />
          </div>
          {i < node.children.length - 1 && (
            <div className={`splitter ${node.dir}`} onMouseDown={drag(i)} role="presentation" />
          )}
        </Fragment>
      ))}
    </div>
  )
}

export default function Agents() {
  const {
    terminals: allTerminals,
    projects,
    refreshTerminals,
    focusTerminal,
    pendingAgent,
    pendingWorkspace,
    set,
    ready,
    agents,
    inboxOpen,
    historyOpen,
    attentionCount,
    parks,
    sessionWindows,
    projectId,
    setProject
  } = useApp()
  const terminals = useMemo(() => allTerminals.filter((t) => !t.hidden), [allTerminals])
  const now = useNow()
  const allChats = useChats((s) => s.chats)
  const chats = useMemo(() => allChats.filter((c) => !c.archived), [allChats])
  const chatsLoaded = useChats((s) => s.loaded)
  useEffect(() => void useChats.getState().load(), [])
  const closeChat = useChats((s) => s.close)
  const layout = useLayout()
  const { open: archiveOpen, hide: hideArchive } = useArchive()
  const [worktrees, setWorktrees] = useState<Record<string, Worktree[]>>({})
  const [creating, setCreating] = useState<{ kind?: SessionKind; placement?: Placement } | null>(null)
  const [newWt, setNewWt] = useState<Project | null>(null)
  const [handoff, setHandoff] = useState<TerminalInfo | null>(null)
  const [explain, setExplain] = useState<string | null>(null)
  const [keys, setKeys] = useState(false)
  const [overview, setOverview] = useState(false)
  const [herdr, setHerdr] = useState(false)
  const inboxButton = useRef<HTMLButtonElement>(null)
  const backToInbox = useRef(false)
  useEffect(() => {
    if (inboxOpen || !backToInbox.current) return
    backToInbox.current = false
    inboxButton.current?.focus()
  }, [inboxOpen])
  const { peek, hide: hidePeek, rowProps: peekProps } = useSessionPeek()
  const [selected, setSelected] = useState<string[]>([])
  const [broadcastText, setBroadcastText] = useState('')
  const [side, setSide] = useState(true)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [prefix, setPrefix] = useState(false)
  const { roots, of } = useWorkspaces(projects, worktrees)
  const starting = useSessionStarts(anyPending)

  const loadWorktrees = useCallback(async () => {
    const entries = await Promise.all(
      projects.map(async (p) => [p.id, await api.worktreeList(p.id).catch(() => [] as Worktree[])] as const)
    )
    setWorktrees(Object.fromEntries(entries))
  }, [projects])
  useEffect(() => {
    void layout.load()
    void loadWorktrees()
    const t = setInterval(() => void loadWorktrees(), 30_000)
    return () => clearInterval(t)
  }, [loadWorktrees, starting])

  useEffect(() => {
    if (!layout.loaded || !ready || !chatsLoaded || starting) return
    const live = new Set([...terminals.map((t) => t.id), ...chats.map((c) => c.id)])
    for (const tab of layout.tabs) for (const p of leaves(tab.root)) if (!live.has(p.id)) layout.remove(p.id)
    for (const t of terminals) if (!layout.locate(t.id)) layout.place({ type: 'term', id: t.id }, of(t.cwd))
    for (const c of chats) if (!c.dock && !layout.locate(c.id)) layout.place({ type: 'chat', id: c.id }, of(c.cwd))
  }, [terminals, chats, layout.loaded, ready, chatsLoaded, of, starting])

  const wsKeys = useMemo(() => {
    const used = new Set(layout.tabs.map((t) => t.workspace))
    return [
      ...roots.map((r) => r.key).filter((k) => used.has(k)),
      ...[...used].filter((k) => !roots.some((r) => r.key === k))
    ]
  }, [roots, layout.tabs])
  const workspace = layout.workspace && wsKeys.includes(layout.workspace) ? layout.workspace : wsKeys[0]
  const tabs = layout.tabs.filter((t) => t.workspace === workspace)
  const tab = tabs.find((t) => t.id === layout.active[workspace || '']) || tabs[0]
  const zoomedPane = tab?.zoomed && tab.root ? leaves(tab.root).find((p) => p.id === tab.zoomed) : undefined

  const jump = useCallback(
    (id: string) => {
      const where = useLayout.getState().locate(id)
      if (!where) return
      useApp.getState().set({ inboxOpen: false })
      hideArchive()
      layout.activate(where.workspace, where.id)
      layout.focus(where.id, id)
    },
    [layout, hideArchive]
  )
  const openTab = (t: { workspace: string; id: string }) => {
    setHerdr(false)
    set({ inboxOpen: false })
    hideArchive()
    layout.activate(t.workspace, t.id)
  }
  const openFromInbox = (id: string) => {
    setHerdr(false)
    jump(id)
    setTimeout(() => document.querySelector<HTMLElement>(`[data-pane="${id}"] textarea`)?.focus(), 80)
  }
  useEffect(() => {
    if (!pendingAgent) return
    if (pendingWorkspace && projects.some((p) => !(p.id in worktrees))) return
    setCreating({ kind: pendingAgent, placement: pendingWorkspace ? { ws: pendingWorkspace } : undefined })
    set({ pendingAgent: undefined, pendingWorkspace: undefined })
  }, [pendingAgent, pendingWorkspace, worktrees, set])
  useEffect(() => {
    if (!focusTerminal || !layout.loaded) return
    if (layout.locate(focusTerminal)) {
      jump(focusTerminal)
      set({ focusTerminal: undefined })
    }
  }, [focusTerminal, layout.loaded, layout.tabs, jump, set])

  const answers = waitingChats(chats, parks, now).length
  const termById = useMemo(() => new Map(terminals.map((t) => [t.id, t])), [terminals])
  const chatById = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats])
  const stateOf = (id: string): SessionStatus | undefined => {
    const chat = chatById.get(id)
    return termById.get(id)?.status || (chat && chatStatus(chat))
  }

  const [deleting, setDeleting] = useState<{ id: string; label: string; chat: boolean }>()
  const closePane = (id: string, confirmed = false) =>
    attempt(async () => {
      const t = termById.get(id)
      if (
        !confirmed &&
        t &&
        t.kind !== 'shell' &&
        (t.status === 'working' || t.status === 'blocked') &&
        !window.confirm(`${t.title} jeszcze pracuje. Zakończyć sesję?`)
      )
        return
      if (t) await api.termKill(id)
      if (chatById.get(id)) closeChat(id)
      layout.remove(id)
      await refreshTerminals()
    })
  const [forgetting, setForgetting] = useState<{ key: string; count: number }>()
  const forgetDirectory = (key: string) =>
    attempt(async () => {
      const gone = layout.tabs.filter((t) => t.workspace === key)
      await Promise.all(
        gone
          .flatMap((t) => leaves(t.root))
          .map(async (p) => {
            if (termById.get(p.id)) await api.termKill(p.id).catch(() => undefined)
            if (chatById.get(p.id)) closeChat(p.id)
          })
      )
      for (const t of gone) layout.closeTab(t.id)
      await refreshTerminals()
    }, 'Usunięto katalog z listy.')
  const closeTab = (t: TabLayout) =>
    attempt(async () => {
      const panes = leaves(t.root)
      const busy = panes.filter((p) => ['working', 'blocked'].includes(stateOf(p.id) || ''))
      if (
        panes.length &&
        !window.confirm(
          `Zamknąć kartę „${t.title}” i ${panes.length} sesji${busy.length ? ` (${busy.length} wciąż pracuje)` : ''}?`
        )
      )
        return
      await Promise.all(
        panes.map(async (p) => {
          if (termById.get(p.id)) await api.termKill(p.id).catch(() => undefined)
          if (chatById.get(p.id)) closeChat(p.id)
        })
      )
      layout.closeTab(t.id)
      await refreshTerminals()
    })

  const quickSplit = (dir: Dir) =>
    attempt(async () => {
      if (!tab) return
      const target = tab.focused || leaves(tab.root)[0]?.id
      const src = target ? termById.get(target) || chatById.get(target) : undefined
      const cwd = src?.cwd || activeProjects(projects)[0]?.path
      if (!cwd) return
      const t = await api.termCreate({ kind: 'shell', cwd, projectId: src?.projectId })
      layout.place({ type: 'term', id: t.id }, tab.workspace, { tabId: tab.id, target, dir })
      await refreshTerminals()
    })
  const moveFocus = (delta: number) => {
    if (!tab) return
    const list = leaves(tab.root)
    const at = list.findIndex((p) => p.id === tab.focused)
    const next = list[(at + delta + list.length) % list.length]
    if (next) {
      layout.focus(tab.id, next.id)
      document.querySelector<HTMLElement>(`[data-pane="${next.id}"] textarea`)?.focus()
    }
  }

  const jumpToWaiting = () => {
    const waiting = byParkedUrgency(terminals, parks, now).filter((t) => isWaiting(t, parks, now))
    if (!waiting.length) return
    const at = waiting.findIndex((t) => t.id === tab?.focused)
    jump(waiting[(at + 1) % waiting.length].id)
  }

  const jumpToDecision = () => {
    const next = nextWaiting(
      byUrgency(terminals).filter((t) => !isAway(parks[t.id], now)),
      tab?.focused
    )
    if (!next) return useApp.getState().toast('info', 'Żaden agent nie czeka na decyzję.')
    jump(next.id)
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-pane="${next.id}"] textarea`)?.focus())
  }

  const recentRef = useRef<string[]>([])
  const recentAt = useRef(-1)
  const cycling = useRef(false)
  const focusedId = tab?.focused
  useEffect(() => {
    if (cycling.current || !focusedId) return
    recentRef.current = touchRecent(recentRef.current, focusedId)
  }, [focusedId])
  useEffect(() => {
    const alive = () => {
      const ids = new Set(useLayout.getState().tabs.flatMap((t) => leaves(t.root).map((p) => p.id)))
      return (id: string) => ids.has(id)
    }
    const show = (id: string) => {
      const where = useLayout.getState().locate(id)
      if (!where) return
      useLayout.getState().activate(where.workspace, where.id)
      useLayout.getState().focus(where.id, id)
      setTimeout(() => document.querySelector<HTMLElement>(`[data-pane="${id}"] textarea`)?.focus(), 60)
    }
    const finish = () => {
      if (!cycling.current) return
      cycling.current = false
      const id = recentRef.current[recentAt.current]
      recentAt.current = -1
      if (id) recentRef.current = touchRecent(recentRef.current, id)
    }
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Control' && cycling.current) return
      if (e.key !== 'Tab' || !e.ctrlKey || e.metaKey || e.altKey) return
      if (document.querySelector('.overlay')) return
      const list = pruneRecent(recentRef.current, alive())
      recentRef.current = list
      const next = stepRecent(list, cycling.current ? recentAt.current : -1, e.shiftKey ? -1 : 1)
      if (next < 0) return
      e.preventDefault()
      e.stopPropagation()
      cycling.current = true
      recentAt.current = next
      show(list[next])
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Control') finish()
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', finish)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', finish)
    }
  }, [])
  const focusedTerm = tab?.focused ? termById.get(tab.focused) : undefined
  const prefixRef = useRef(false)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const arm = (on: boolean) => {
      prefixRef.current = on
      setPrefix(on)
      clearTimeout(timer)
      if (on) timer = setTimeout(() => arm(false), 2000)
    }
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('.overlay')) return
      const stop = () => (e.preventDefault(), e.stopPropagation())
      if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'b')
        return (stop(), markOnboarding('prefix'), arm(!prefixRef.current))
      if (isMac && e.metaKey && !e.altKey) {
        if (e.key.toLowerCase() === 'd') return (stop(), void quickSplit(e.shiftKey ? 'col' : 'row'))
        if (e.key.toLowerCase() === 't' && workspace) return (stop(), layout.addTab(workspace))
      }
      if (!prefixRef.current || ['Control', 'Shift', 'Meta', 'Alt'].includes(e.key)) return
      stop()
      arm(false)
      const k = e.key
      if (k === 'v' || k === '%') void quickSplit('row')
      else if (k === '-' || k === '"') void quickSplit('col')
      else if (k === 'a')
        setCreating({
          placement: tab ? { ws: tab.workspace, tabId: tab.id, target: tab.focused, dir: 'row' } : undefined
        })
      else if (k === 'c' && workspace) layout.addTab(workspace)
      else if ((k === 'n' || k === 'p') && tab) {
        const i = tabs.findIndex((t) => t.id === tab.id)
        const next = tabs[(i + (k === 'n' ? 1 : -1) + tabs.length) % tabs.length]
        if (next) layout.activate(next.workspace, next.id)
      } else if (/^[1-9]$/.test(k) && tabs[Number(k) - 1])
        layout.activate(tabs[Number(k) - 1].workspace, tabs[Number(k) - 1].id)
      else if (k === 'z' && tab?.focused) layout.zoom(tab.id, tab.focused)
      else if (k === 'x' && tab?.focused) void closePane(tab.focused)
      else if (k === 'ArrowRight' || k === 'ArrowDown') moveFocus(1)
      else if (k === 'ArrowLeft' || k === 'ArrowUp') moveFocus(-1)
      else if (k === 'w' && wsKeys.length)
        layout.setWorkspace(wsKeys[(wsKeys.indexOf(workspace || '') + 1) % wsKeys.length])
      else if (k === 'b') setSide((s) => !s)
      else if (k === 'o') setOverview(true)
      else if (k === 'j') jumpToWaiting()
      else if (k === 'd') jumpToDecision()
      else if (k === 'u' && canMarkUnread(focusedTerm)) setUnread(focusedTerm.id, !isUnread(focusedTerm.id))
      else if (k === 'i') set({ inboxOpen: !useApp.getState().inboxOpen })
      else if (k === 'h') set({ historyOpen: true })
      else if (k === '?') setKeys(true)
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })

  const toggleSelect = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const sendBroadcast = async () => {
    const live = selected.filter((id) => termById.get(id)?.status !== 'exited')
    if (!live.length || !broadcastText.trim() || !(await mayHandOver(broadcastText))) return
    void api.termBroadcast(live, broadcastText)
    setBroadcastText('')
  }

  const render = (p: PaneRef) => {
    if (!tab) return null
    const visible = !tab.zoomed || tab.zoomed === p.id
    if (p.type === 'chat') {
      const c = chatById.get(p.id)
      return c ? (
        <div className="pane-slot" data-pane={p.id}>
          <ChatPane chat={c} tab={tab} visible={visible} onClose={() => void closePane(p.id)} />
        </div>
      ) : null
    }
    const t = termById.get(p.id)
    if (!t)
      return (
        <div className="pane-slot empty">
          <Spinner />
        </div>
      )
    if (sessionWindows.includes(t.id))
      return (
        <div className="pane-slot empty" data-pane={p.id}>
          <Empty icon={<AppWindow />} title={`${t.title}: w osobnym oknie`}>
            <div className="row">
              <Button size="sm" onPress={() => void attempt(() => api.sessionWindow(t.id, true))}>
                Pokaż okno
              </Button>
              <Button size="sm" variant="ghost" onPress={() => void attempt(() => api.sessionWindow(t.id, false))}>
                Przywróć tutaj
              </Button>
            </div>
          </Empty>
        </div>
      )
    return (
      <div className="pane-slot" data-pane={p.id}>
        <TermPane
          t={t}
          pane={p}
          tab={tab}
          visible={visible}
          selected={selected.includes(t.id)}
          onSelect={() => toggleSelect(t.id)}
          onSplit={(dir) => setCreating({ placement: { ws: tab.workspace, tabId: tab.id, target: t.id, dir } })}
          onClose={() => void closePane(t.id)}
          onHandoff={setHandoff}
          onExplain={setExplain}
        />
      </div>
    )
  }

  const rows = sortByParkThen(
    [
      ...terminals.map((t) => ({
        id: t.id,
        label: t.name ? `@${t.name}` : t.title,
        title: t.title,
        kind: kindOf(t),
        status: t.status,
        ws: of(t.cwd)
      })),
      ...chats
        .filter((c) => !c.dock)
        .map((c) => ({
          id: c.id,
          label: c.title,
          title: c.title,
          kind: c.agent as SessionKind,
          status: chatStatus(c) as SessionStatus,
          ws: of(c.cwd)
        }))
    ],
    parks,
    now,
    byHand(parks)
  )
  const [chosenLabel, setLabelFilter] = useState('')
  const [renaming, setRenaming] = useState<string>()
  const sidePane = usePaneWidth('skribly.agents.side', 288, 264, 560)
  const labelFilter = activeLabel(parks, chosenLabel)
  const shownRows = labelFilter ? rows.filter((row) => parks[row.id]?.label === labelFilter) : rows
  const order = useSessionOrder(rows, shownRows, now, hidePeek)
  const sessionsIn = (key: string) => shownRows.filter((row) => row.ws === key && !parks[row.id]?.group)
  const groups = projects
    .map((p) => ({
      project: p,
      items: [
        { key: norm(p.path), label: 'główna', wt: undefined as Worktree | undefined },
        ...(worktrees[p.id] || []).filter((w) => !w.main).map((w) => ({ key: norm(w.path), label: w.branch, wt: w }))
      ]
    }))
    .filter(
      (g) => !g.project.archived || g.items.some((i) => wsKeys.includes(i.key) || rows.some((row) => row.ws === i.key))
    )
  const orphans = wsKeys.filter((k) => !roots.some((r) => r.key === k))
  const openWs = (key: string) => {
    hideArchive()
    layout.openWorkspace(key)
  }
  const attention = terminals.filter((t) => isWaiting(t, parks, now)).length
  const drop = useSessionDrop({ chats: chatById, terminals: termById }, openFromInbox)

  const agRow = (i: (typeof rows)[number], place?: string) => (
    <div
      key={i.id}
      data-session={i.id}
      data-files-over={drop.over === i.id || undefined}
      className={`ag-row ${tab?.focused === i.id && workspace === i.ws ? 'active' : ''} ${isSettled(parks[i.id]) ? 'settled' : ''}`}
      role="presentation"
      {...order.rowProps(i.id)}
      onClick={() => jump(i.id)}
      {...(termById.has(i.id) && renaming !== i.id ? peekProps(i.id) : {})}
    >
      <AgentAvatar id={i.kind} size={16} />
      {renaming === i.id ? (
        <span className="grow">
          <NameInput
            value={i.title}
            label="Nazwa sesji"
            onSave={(name) =>
              termById.has(i.id)
                ? void attempt(() => api.termRename(i.id, name))
                : useChats.getState().patch(i.id, { title: name, titled: true })
            }
            onClose={() => setRenaming(undefined)}
          />
        </span>
      ) : (
        <span className="grow ellipsis" title={place} onDoubleClick={() => (hidePeek(), setRenaming(i.id))}>
          {i.label}
        </span>
      )}
      <SessionLabelBadge id={i.id} />
      <SessionNoteMark id={i.id} />
      <SessionWarningMark id={i.id} />
      <SnoozeBadge id={i.id} />
      <SessionLabelMenu id={i.id} onMove={hidePeek} />
      <SessionGroupMenu id={i.id} onMove={hidePeek}>
        {(close) => (
          <>
            <button type="button" className="tb-item" onClick={() => (close(), setTimeout(() => setRenaming(i.id)))}>
              <Pencil size={13} /> Zmień nazwę
            </button>
            <OrderItems id={i.id} order={order} close={close} />
          </>
        )}
      </SessionGroupMenu>
      <SessionParkControls id={i.id} />
      <span className={`state s-${i.status}`}>
        <span className={`status-dot ${i.status}`} /> {STATUS_LABEL[i.status]}
      </span>
      <IconButton
        label={tr(`Usuń sesję: ${i.label}`)}
        size="sm"
        className="hover-only"
        onPress={() => {
          hidePeek()
          setDeleting({ id: i.id, label: i.label, chat: chatById.has(i.id) })
        }}
      >
        <Trash2 size={13} />
      </IconButton>
    </div>
  )

  const wsRow = (key: string, label: React.ReactNode, wt?: Worktree, project?: Project) => {
    const items = sessionsIn(key)
    const state = roll(items.map((i) => i.status))
    return (
      <div key={key}>
        <div
          className={`ws-row ${workspace === key ? 'active' : ''}`}
          role="presentation"
          onClick={() => openWs(key)}
          title={key}
        >
          {wt ? <GitBranch size={13} /> : <FolderGit2 size={13} />}
          <span className="grow ellipsis">{label}</span>
          {state && <span className={`status-dot ${state}`} title={STATUS_LABEL[state]} />}
          {items.length > 0 && <span className="tiny muted">{items.length}</span>}
          {!project && (
            <IconButton
              label={tr(`Usuń katalog z listy: ${key.split('/').slice(-2).join('/')}`)}
              size="sm"
              className="hover-only"
              onPress={() => {
                const count = layout.tabs
                  .filter((t) => t.workspace === key)
                  .reduce((sum, t) => sum + leaves(t.root).length, 0)
                if (count) setForgetting({ key, count })
                else void forgetDirectory(key)
              }}
            >
              <Trash2 />
            </IconButton>
          )}
          {wt && project && (
            <IconButton
              label="Usuń worktree (gałąź zostaje)"
              size="sm"
              className="hover-only"

              onPress={() => {
                if (!window.confirm(`Usunąć worktree ${wt.branch}? Gałąź zostanie, katalog zniknie.`)) return
                void attempt(async () => {
                  try {
                    await api.worktreeRemove({ projectId: project.id, path: wt.path })
                  } catch (err) {
                    if (!window.confirm(`${(err as Error).message}\n\nUsunąć mimo niezapisanych zmian?`)) return
                    await api.worktreeRemove({ projectId: project.id, path: wt.path, force: true })
                  }
                  await loadWorktrees()
                }, 'Worktree usunięty.')
              }}
            >
              <Trash2 />
            </IconButton>
          )}
        </div>
        {items.map((i) => agRow(i))}
      </div>
    )
  }

  return (
    <div className="view flush">
      <div
        className={`split ${side ? 'list-split' : ''}`}
        style={
          side ? ({ '--pane-width': `${sidePane.width}px` } as React.CSSProperties) : { gridTemplateColumns: '1fr' }
        }
      >
        {side && (
          <div className="pane side ws-side">
            <div className="pane-head">
              <span className="grow">Obszary robocze</span>
              {attention > 0 && (
                <Tooltip content={`Następny czekający agent (${PREFIX} j)`}>
                  <Button
                    variant="ghost"
                    size="sm"

                    onPress={jumpToWaiting}
                  >
                    <BellRing /> {attention}
                  </Button>
                </Tooltip>
              )}
              <IconButton label={`Ukryj (${PREFIX} b)`} size="sm" onPress={() => setSide(false)}>
                <PanelLeftClose />
              </IconButton>
            </div>
            <div style={{ padding: '6px 6px 12px' }} {...drop.list}>
              <SessionLabelFilter value={labelFilter} onChange={setLabelFilter} />
              <output className="sr-only" data-no-i18n>
                {order.place}
              </output>
              <SessionGroups rows={shownRows} stateOf={(list) => roll(list.map((i) => i.status))}>
                {(i) => agRow(i, i.ws)}
              </SessionGroups>
              {groups.map(({ project, items }) => {
                const open = !collapsed.has(project.id)
                const state = roll(items.flatMap((i) => sessionsIn(i.key).map((s) => s.status)))
                return (
                  <div key={project.id} className="ws-group">
                    <div className="ws-head">
                      <button
                        type="button"
                        className="ws-fold ws-chevron"
                        aria-expanded={open}
                        aria-label={tr(`Obszary projektu ${project.name}`)}
                        onClick={() =>
                          setCollapsed((c) => {
                            const n = new Set(c)
                            if (n.has(project.id)) n.delete(project.id)
                            else n.add(project.id)
                            return n
                          })
                        }
                      >
                        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      </button>
                      <button
                        type="button"
                        className="ws-fold"
                        aria-current={project.id === projectId || undefined}
                        title={project.path}
                        onClick={() => {
                          setProject(project.id)
                          openWs(norm(project.path))
                        }}
                      >
                        <span className="status-dot" style={{ background: project.color }} />
                        <strong className="grow ellipsis" translate="no">
                          {project.name}
                        </strong>
                      </button>
                      {project.archived && <span className="badge">w archiwum</span>}
                      {state && !open && <span className={`status-dot ${state}`} />}
                      <IconButton
                        label="Nowy worktree"
                        size="sm"
                        className="hover-only"

                        onPress={() => setNewWt(project)}
                      >
                        <Plus />
                      </IconButton>
                      <RemoveProjectButton project={project} className="hover-only" />
                    </div>
                    {open && items.map((i) => wsRow(i.key, i.label, i.wt, project))}
                  </div>
                )
              })}
              {orphans.length > 0 && (
                <div className="ws-group">
                  <div className="ws-head">
                    <strong className="grow">Inne katalogi</strong>
                  </div>
                  {orphans.map((k) => wsRow(k, k.split('/').slice(-2).join('/')))}
                </div>
              )}
              {!groups.length && (
                <p className="muted small" style={{ padding: 8 }}>
                  Dodaj projekt na górnym pasku — każde repozytorium i jego worktree to osobny obszar.
                </p>
              )}
              <ArchiveButton />
            </div>
          </div>
        )}
        <div className="pane" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div className="tabs agents-bar">
            {!side && (
              <IconButton
                label={`Pokaż obszary (${PREFIX} b)`}
                size="sm"
                tooltipPlacement="bottom"
                onPress={() => setSide(true)}
              >
                <PanelLeftOpen />
              </IconButton>
            )}
            <div className="agents-tabs">
              {tabs.map((t, i) => {
                const state = roll(
                  leaves(t.root)
                    .map((p) => stateOf(p.id))
                    .filter((s): s is SessionStatus => Boolean(s))
                )
                return (
                  <div
                    key={t.id}
                    className={`tab ${t.id === tab?.id ? 'active' : ''}`}
                    role="presentation"
                    onClick={() => openTab(t)}
                    onDoubleClick={() => setRenaming(t.id)}
                  >
                    {state && <span className={`status-dot ${state}`} />}
                    <span className="tiny muted">{i + 1}</span>{' '}
                    {renaming === t.id ? (
                      <NameInput
                        value={t.title}
                        label="Nazwa karty"
                        onSave={(name) => layout.renameTab(t.id, name)}
                        onClose={() => setRenaming(undefined)}
                      />
                    ) : (
                      <span title="Kliknij dwukrotnie, żeby zmienić nazwę">{t.title}</span>
                    )}
                    <span className="tiny muted">{leaves(t.root).length || ''}</span>
                    <button
                      className="x"
                      aria-label="Zamknij kartę"
                      onClick={(e) => (e.stopPropagation(), void closeTab(t))}
                    >
                      <X size={12} />
                    </button>
                  </div>
                )
              })}
              {workspace && (
                <IconButton
                  label={`Nowa karta (${PREFIX} c)`}
                  size="sm"
                  tooltipPlacement="bottom"

                  onPress={() => layout.addTab(workspace)}
                >
                  <Plus />
                </IconButton>
              )}
            </div>
            {prefix && <span className="badge accent pulse">{PREFIX}…</span>}
            <Button
              size="sm"
              onPress={() =>
                setCreating({
                  placement: tab ? { ws: tab.workspace, tabId: tab.id, target: tab.focused, dir: 'row' } : undefined
                })
              }
              data-tour="new-agent"
            >
              <Plus />{' '}
              <span className="bar-label" data-keep="">
                Nowa sesja
              </span>
            </Button>
            <div className="row agents-broadcast" data-tour="broadcast">
              <Input
                className="grow"
                value={broadcastText}
                onChange={(e) => setBroadcastText(e.target.value)}
                placeholder={
                  selected.length ? `Do ${selected.length} zaznaczonych…` : 'Zaznacz panele (☑), żeby wysłać im to samo'
                }
                onKeyDown={(e) => e.key === 'Enter' && void sendBroadcast()}
              />
              <Tooltip placement="bottom" content="Wyślij do zaznaczonych paneli">
                <Button
                  variant="outline"
                  size="sm"
                  isDisabled={!selected.length || !broadcastText.trim()}
                  onPress={() => void sendBroadcast()}
                  aria-label="Wyślij do zaznaczonych paneli"
                >
                  <Send /> {selected.length || ''}
                </Button>
              </Tooltip>
            </div>
            <Tooltip placement="bottom" content={`Skrzynka: sesje, które czekają na Ciebie (${PREFIX} i)`}>
              <ToggleButton
                ref={inboxButton}
                variant="ghost"
                size="sm"
                isSelected={inboxOpen}
                onChange={(on) => set({ inboxOpen: on })}
                data-tour="inbox"
              >
                <Inbox /> <span className="bar-label">Skrzynka</span>
                {attentionCount + answers > 0 ? (
                  <span className="badge warn">{attentionCount + answers}</span>
                ) : (
                  <LeftCount />
                )}
              </ToggleButton>
            </Tooltip>
            <Tooltip placement="bottom" content={`Historia sesji agentów i wznowienie (${PREFIX} h)`}>
              <Button
                variant="ghost"
                size="sm"

                onPress={() => set({ historyOpen: true })}
              >
                <History /> <span className="bar-label">Historia</span>
              </Button>
            </Tooltip>
            <Tooltip placement="bottom" content="Obszary i agenci z Herdr">
              <ToggleButton variant="ghost" size="sm" isSelected={herdr} onChange={setHerdr} data-tour="herdr">
                <Server /> <span className="bar-label">Herdr</span>
              </ToggleButton>
            </Tooltip>
            <Tooltip placement="bottom" content={`Podgląd agentów (${PREFIX} o)`}>
              <IconButton
                label="Podgląd agentów"
                tooltip={false}
                size="sm"

                onPress={() => setOverview(true)}
              >
                <LayoutGrid />
              </IconButton>
            </Tooltip>
            <IconButton
              label={`Skróty (${PREFIX} ?)`}
              size="sm"
              tooltipPlacement="bottom"
              onPress={() => setKeys(true)}
            >
              <Keyboard />
            </IconButton>
          </div>
          {inboxOpen ? (
            <AttentionInbox
              onOpen={openFromInbox}
              onClose={() => {
                backToInbox.current = true
                set({ inboxOpen: false })
              }}
            />
          ) : archiveOpen ? (
            <SessionArchive />
          ) : herdr ? (
            <HerdrPanel />
          ) : tab?.root ? (
            <div className="board-split">
              {zoomedPane ? render(zoomedPane) : <SplitView node={tab.root} path={[]} tab={tab} render={render} />}
            </div>
          ) : (
            <Empty
              icon={<Bot />}
              title={workspace ? 'Pusta karta' : 'Żaden agent jeszcze nie pracuje'}
              text={`Uruchom Claude Code, Codexa, Cursora, Gemini i innych obok siebie — każdy w swoim panelu, z wykrywaniem stanu (pracuje, czeka na decyzję, skończył), powiadomieniami i wznawianiem po restarcie. ${PREFIX} ? pokazuje skróty.`}
            >
              <div className="row wrap" style={{ justifyContent: 'center' }}>
                {agents
                  .filter((a) => a.installed)
                  .slice(0, 4)
                  .map((a) => (
                    <Button
                      key={a.id}
                      variant="outline"
                      onPress={() =>
                        setCreating({ kind: a.id, placement: tab ? { ws: tab.workspace, tabId: tab.id } : undefined })
                      }
                    >
                      <AgentAvatar id={a.id} size={16} /> {a.name}
                    </Button>
                  ))}
                <Button
                  onPress={() => setCreating({ placement: tab ? { ws: tab.workspace, tabId: tab.id } : undefined })}
                >
                  <Plus /> Nowa sesja
                </Button>
              </div>
            </Empty>
          )}
        </div>
        {side && <SideResizer pane={sidePane} />}
      </div>
      {creating && (
        <NewSession
          initial={creating.kind}
          placement={creating.placement}
          worktrees={worktrees}
          onClose={() => (setCreating(null), void loadWorktrees())}
        />
      )}
      {newWt && (
        <NewWorktree
          project={newWt}
          onClose={() => setNewWt(null)}
          onDone={(wt) => (void loadWorktrees(), openWs(norm(wt.path)))}
        />
      )}
      {forgetting && (
        <Confirm
          title={tr(`Usunąć katalog „${forgetting.key.split('/').slice(-2).join('/')}” z listy?`)}
          text={tr(
            `Zamkną się jego karty i sesje (${forgetting.count}), a rozmowy znikną ze Skribly na stałe. Pliki w katalogu zostają.`
          )}
          action="Usuń z listy"
          onClose={() => setForgetting(undefined)}
          onConfirm={() => forgetDirectory(forgetting.key)}
        />
      )}
      {deleting && (
        <Confirm
          title={tr(`Usunąć sesję „${deleting.label}”?`)}
          text={
            deleting.chat
              ? 'Rozmowa zniknie ze Skribly na stałe. Pliki projektu zostają. Aby tylko schować rozmowę, przenieś ją do archiwum.'
              : 'Terminal zostanie zamknięty, a działający w nim program zatrzymany. Pliki projektu zostają.'
          }
          action="Usuń"
          onClose={() => setDeleting(undefined)}
          onConfirm={() => closePane(deleting.id, true)}
        />
      )}
      {handoff && <Handoff source={handoff} onClose={() => setHandoff(null)} />}
      {explain && <Explain id={explain} onClose={() => setExplain(null)} />}
      {peek && <SessionPeek {...peek} />}
      {overview && (
        <AgentOverview
          terminals={terminals}
          labels={STATUS_LABEL}
          onOpen={(id) => (setOverview(false), jump(id))}
          onClose={() => setOverview(false)}
        />
      )}
      {historyOpen && <SessionHistory onClose={() => set({ historyOpen: false })} />}
      {keys && (
        <Modal title="Skróty paneli" onClose={() => setKeys(false)}>
          <p className="muted small">
            Najpierw {PREFIX} (puść), potem klawisz — jak w tmux i herdr. Skróty działają także wtedy, gdy fokus jest w
            terminalu.
          </p>
          <table className="table">
            <tbody>
              {KEYS.map(([k, v]) => (
                <tr key={k}>
                  <td style={{ width: 170 }}>
                    <kbd>{k}</kbd>
                  </td>
                  <td>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">
            Paleta poleceń: <kbd>{formatShortcut('mod+k')}</kbd>. Agenci mogą też sterować panelami sami: polecenie{' '}
            <code>skribly</code> albo serwer MCP <code>skribly mcp</code> (Ustawienia → Sterowanie).
          </p>
        </Modal>
      )}
    </div>
  )
}
