/*
 * This module contains controls shared by agent chats and terminal sessions.
 * It provides command, model, plugin, remote control, and session status controls.
 *
 * One toolbox per agent and folder; refresh asks the agent again, for example after installing a plugin or
 * adding a command file. Popups are anchored to their button and close on Escape or a click outside;
 * the button's hint stays away until the pointer or the focus comes back. Files
 * dropped from the system give local paths, or an empty list in the browser demo. A popup button that shows a value
 * (the agent, the model) is named by its purpose and that value, so its visible text is part of its accessible name.
 * ContextStat warns when the session is at or above the compact threshold, or 80% of a known context window.
 * SubagentStat opens a list of the session's subagents with the task, kind and state of each.
 * TaskListStat shows the agent's own task list (Claude Code's TodoWrite) beside the subagents and the context. The
 * paperclip offers files or a whole folder; a dropped or picked folder is expanded to its files, skipping
 * dependency, build, hidden and cache directories, up to a cap (src/shared/attach-folder.ts). Okno… lists the
 * windows open on the desktop and attaches a snapshot of the chosen one (ADR 0006, step 1). An attached image can be
 * marked with a pen, arrows and boxes before it is sent; the marked copy replaces the original in the list of files.
 * A terminal gets every picked path; the chat composer keeps the files over the size limit out of its attachments.
 * The model menu shows readable names (src/shared/model-name.ts), keeps the field for another model behind its own row
 * and sets the effort on a scale of bars.
 * The name on a file's chip opens its preview (AttachmentPreview.tsx).
 */
import {
  Bot,
  Check,
  ChevronDown,
  Clock,
  Cpu,
  Gauge,
  ListTodo,
  Paperclip,
  Plug,
  RefreshCw,
  Smartphone,
  Sparkles,
  X
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AgentCommand, AgentId, AgentModel, AgentToolbox, ClaudePlugin } from '@shared/types'
import type { ExpandedAttachments } from '@shared/attach-folder'
import { annotatedName, isImagePath } from '@shared/image-annotate'
import { activeProjects } from '@shared/project-archive'
import { modelName, modelRows, shownModel } from '@shared/model-name'
import { tr } from '../i18n'
import { api } from '../lib/api'
import { AttachmentName } from './AttachmentPreview'
import { ImageAnnotate } from './ImageAnnotate'
import { WindowCaptureDialog } from './WindowCaptureDialog'
import { formatDuration, formatTokens, matchCommands } from '../lib/session'
import { contextFill, overCompactThreshold } from '@shared/compact'
import { todoProgress, type AgentTodo } from '@shared/agent-todos'
import { subagentOrder, type SubagentRun } from '@shared/subagents'
import { ago } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { focusOnMount, Modal, RefInput, Spinner, Switch } from './ui'
import { Button, IconButton } from '@skribly/ui/actions'
import { Popover as KitPopover, Tooltip } from '@skribly/ui/overlays'

export const EFFORT_LABEL: Record<string, string> = {
  low: 'niski',
  medium: 'średni',
  high: 'wysoki',
  xhigh: 'bardzo wysoki',
  max: 'maksymalny'
}

const SOURCE_LABEL: Record<AgentCommand['source'], string> = {
  builtin: 'wbudowane',
  project: 'projekt',
  user: 'Twoje',
  plugin: 'wtyczka'
}

export function useToolbox(agent: AgentId | undefined, cwd: string | undefined) {
  const [toolbox, setToolbox] = useState<AgentToolbox>()
  const [loading, setLoading] = useState(false)
  const refresh = useCallback(
    async (force = true) => {
      if (!agent || !cwd) return
      setLoading(true)
      try {
        setToolbox(await api.agentToolbox(agent, cwd, force))
      } finally {
        setLoading(false)
      }
    },
    [agent, cwd]
  )
  useEffect(() => {
    setToolbox(undefined)
    void refresh(false).catch(() => undefined)
  }, [refresh])
  return { toolbox, loading, refresh }
}

export function Popover({
  button,
  label,
  shown,
  children,
  width = 280,
  active
}: {
  button: ReactNode
  label: string
  shown?: string
  children: (close: () => void) => ReactNode
  width?: number
  active?: boolean
}) {
  const name = shown ? `${tr(label)}: ${shown}` : label
  const [hint, setHint] = useState(true)
  return (
    <KitPopover
      label={label}
      onOpenChange={() => setHint(false)}
      placement="top start"
      className="tb-popover"
      trigger={
        <Tooltip content={label} isDisabled={!hint}>
          <Button
            variant="ghost"
            size="sm"
            className={active ? 'tb-active' : undefined}
            aria-label={name}
            onHoverStart={() => setHint(true)}
            onBlur={() => setHint(true)}
          >
            {button}
          </Button>
        </Tooltip>
      }
    >
      {(close) => <div style={{ width }}>{children(close)}</div>}
    </KitPopover>
  )
}

export function ModelMenu({
  toolbox,
  model,
  reported,
  effort,
  onModel,
  onEffort,
  onRefresh,
  loading
}: {
  toolbox?: AgentToolbox
  model?: string
  reported?: string
  effort?: string
  onModel: (id: string | undefined) => void
  onEffort?: (level: string | undefined) => void
  onRefresh: () => void
  loading?: boolean
}) {
  const [custom, setCustom] = useState<string>()
  if (!toolbox?.canPickModel) return null
  const chosen = toolbox.models.find((m) => m.id === model)
  const label = shownModel(model, chosen?.label, reported) || 'Domyślny'
  const names = modelRows(toolbox.models)
  const now = reported && !model ? modelName(reported) : ''
  const pick = (m: AgentModel | undefined, close: () => void) => (onModel(m?.id), close())
  return (
    <Popover
      label="Zmień model"
      shown={`${tr(label)}${effort ? ` · ${tr(EFFORT_LABEL[effort] ?? effort)}` : ''}`}
      width={270}
      button={
        <>
          <Cpu size={13} aria-hidden /> <span className="ellipsis">{label}</span>
          {effort ? <span className="tb-sub tb-wide">· {EFFORT_LABEL[effort] ?? effort}</span> : null}{' '}
          <ChevronDown size={12} aria-hidden />
        </>
      }
    >
      {(close) => (
        <>
          <div className="tb-menu-head">
            <span className="grow">Model</span>
            <IconButton label="Odśwież listę modeli" size="sm" onPress={onRefresh}>
              {loading ? <Spinner /> : <RefreshCw size={13} />}
            </IconButton>
          </div>
          <button type="button" className={`tb-item ${!model ? 'on' : ''}`} onClick={() => pick(undefined, close)}>
            <span className="grow">Domyślny</span>
            {now && (
              <span className="tb-sub" translate="no">
                {now}
              </span>
            )}
            {!model && <Check size={13} />}
          </button>
          {toolbox.models.map((m, i) => (
            <button
              type="button"
              key={m.id}
              className={`tb-item ${model === m.id ? 'on' : ''}`}
              onClick={() => pick(m, close)}
            >
              <span className="grow ellipsis" title={m.id}>
                {names[i]}
              </span>
              {m.hint && <span className="tb-sub">{m.hint}</span>}
              {model === m.id && <Check size={13} />}
            </button>
          ))}
          {custom === undefined ? (
            <button type="button" className="tb-item tb-more" onClick={() => setCustom('')}>
              Inny model…
            </button>
          ) : (
            <form
              className="tb-custom"
              onSubmit={(e) => (
                e.preventDefault(),
                custom.trim() && (onModel(custom.trim()), setCustom(undefined), close())
              )}
            >
              <RefInput
                ref={focusOnMount}
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                placeholder="Inny model, np. pełna nazwa"
                aria-label="Inny model"
                spellCheck={false}
              />
            </form>
          )}
          {onEffort && toolbox.efforts.length > 0 && (
            <EffortScale levels={toolbox.efforts} effort={effort} onEffort={onEffort} />
          )}
        </>
      )}
    </Popover>
  )
}

function EffortScale({
  levels,
  effort,
  onEffort
}: {
  levels: string[]
  effort?: string
  onEffort: (level: string | undefined) => void
}) {
  const at = effort ? levels.indexOf(effort) : -1
  return (
    <div className="tb-effort">
      <div className="tb-effort-head">
        <span className="grow">
          Wysiłek: <strong>{effort ? (EFFORT_LABEL[effort] ?? effort) : 'domyślny'}</strong>
        </span>
        {effort && (
          <button type="button" className="tb-effort-reset" onClick={() => onEffort(undefined)}>
            Przywróć domyślny
          </button>
        )}
      </div>
      <div className="tb-effort-scale" role="group" aria-label={tr('Wysiłek')}>
        {levels.map((level, i) => (
          <button
            type="button"
            key={level}
            className={i <= at ? 'on' : ''}
            aria-pressed={effort === level}
            aria-label={tr(EFFORT_LABEL[level] ?? level)}
            title={tr(EFFORT_LABEL[level] ?? level)}
            onClick={() => onEffort(level)}
          />
        ))}
      </div>
      <div className="tb-effort-ends" aria-hidden="true">
        <span>szybciej</span>
        <span>dokładniej</span>
      </div>
    </div>
  )
}

export function CommandList({
  commands,
  query,
  active,
  onPick,
  onHover
}: {
  commands: AgentCommand[]
  query: string
  active: number
  onPick: (c: AgentCommand) => void
  onHover?: (i: number) => void
}) {
  const list = useMemo(() => matchCommands(commands, query).slice(0, 60), [commands, query])
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
  }, [active])
  if (!list.length) return <div className="tb-empty">Brak pasujących poleceń.</div>
  return (
    <div className="tb-commands" ref={box} role="listbox" aria-label="Polecenia">
      {list.map((c, i) => (
        <button
          type="button"
          role="option"
          aria-selected={i === active}
          key={c.name}
          className={`tb-item ${i === active ? 'on' : ''}`}
          onMouseEnter={() => onHover?.(i)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(c)}
        >
          <code>/{c.name}</code>
          <span className="tb-sub ellipsis grow">{c.description || SOURCE_LABEL[c.source]}</span>
        </button>
      ))}
    </div>
  )
}

export function PluginsMenu({ projectId, afterChange }: { projectId?: string; afterChange?: () => void }) {
  const setView = useApp((s) => s.setView)
  return (
    <Popover label="Wtyczki" width={300} button={<Plug size={13} />}>
      {(close) => (
        <PluginList projectId={projectId} afterChange={afterChange} onManage={() => (close(), setView('claude'))} />
      )}
    </Popover>
  )
}

export function PluginsDialog({
  projectId,
  afterChange,
  onClose
}: {
  projectId?: string
  afterChange?: () => void
  onClose: () => void
}) {
  const setView = useApp((s) => s.setView)
  return (
    <Modal title="Wtyczki" onClose={onClose}>
      <PluginList projectId={projectId} afterChange={afterChange} onManage={() => (onClose(), setView('claude'))} />
    </Modal>
  )
}

function PluginList({
  projectId,
  afterChange,
  onManage
}: {
  projectId?: string
  afterChange?: () => void
  onManage: () => void
}) {
  const [plugins, setPlugins] = useState<ClaudePlugin[]>()
  const load = useCallback(() => api.pluginsCatalog(projectId).then((c) => setPlugins(c.installed)), [projectId])
  useEffect(() => void load().catch(() => setPlugins([])), [load])
  const toggle = (p: ClaudePlugin, enabled: boolean) =>
    attempt(async () => {
      await api.pluginToggle({ id: p.id, enabled, scope: p.scope || 'user', projectId })
      await load()
      afterChange?.()
    })
  return (
    <>
      <div className="tb-menu-head">
        <span className="grow">Wtyczki</span>
      </div>
      {!plugins ? (
        <div className="tb-empty">
          <Spinner />
        </div>
      ) : !plugins.length ? (
        <div className="tb-empty">Nie ma zainstalowanych wtyczek.</div>
      ) : (
        <div className="tb-commands">
          {plugins.map((p) => (
            <label key={p.id} className="tb-item">
              <span className="grow ellipsis">{p.title || p.name}</span>
              <Switch on={p.enabled} onChange={(on) => void toggle(p, on)} label={p.title || p.name} />
            </label>
          ))}
        </div>
      )}
      <button type="button" className="tb-item" onClick={onManage}>
        <Sparkles size={13} /> Zarządzaj wtyczkami i MCP
      </button>
    </>
  )
}

export async function expandPicked(paths: string[]): Promise<ExpandedAttachments> {
  if (!paths.length) return { files: [] }
  const expanded = await api.expandAttachments(paths)
  const { files, truncated } = expanded
  if (truncated) useApp.getState().toast('info', `Dołączono ${files.length} plików. Reszta folderu została pominięta.`)
  else if (!files.length) useApp.getState().toast('info', 'W folderze nie ma plików do dołączenia.')
  return expanded
}

export function AttachButton({
  onFiles,
  projectId,
  onProject
}: {
  onFiles: (paths: string[]) => void
  projectId?: string
  onProject?: (folder: string) => void
}) {
  const [windows, setWindows] = useState(false)
  const [projectsOpen, setProjectsOpen] = useState(false)
  const projects = activeProjects(useApp((s) => s.projects)).filter((p) => p.id !== projectId)
  const pick = (kind: 'files' | 'folder', close: () => void) =>
    void attempt(async () => {
      close()
      const picked =
        kind === 'folder'
          ? [await api.pickFolder('Dołącz folder')].filter((p): p is string => !!p)
          : await api.pickFiles('Dołącz pliki')
      const { files } = await expandPicked(picked)
      if (files.length) onFiles(files)
    })
  return (
    <>
      <Popover label="Dołącz" width={180} button={<Paperclip size={13} />}>
        {(close) => (
          <div className="col" style={{ gap: 2, padding: 4 }}>
            <Button variant="ghost" size="sm" onPress={() => pick('files', close)}>
              Pliki
            </Button>
            <Button variant="ghost" size="sm" onPress={() => pick('folder', close)}>
              Folder
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onPress={() => {
                close()
                setWindows(true)
              }}
            >
              {tr('Okno…')}
            </Button>
            {onProject && projects.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onPress={() => {
                  close()
                  setProjectsOpen(true)
                }}
              >
                Inny projekt…
              </Button>
            )}
          </div>
        )}
      </Popover>
      {windows && <WindowCaptureDialog onPick={(files) => onFiles(files)} onClose={() => setWindows(false)} />}
      {projectsOpen && onProject && (
        <Modal title="Odwołaj się do innego projektu" onClose={() => setProjectsOpen(false)}>
          <div className="col" style={{ gap: 2 }}>
            {projects.map((p) => (
              <Button
                key={p.id}
                variant="ghost"
                size="sm"
                onPress={() => {
                  setProjectsOpen(false)
                  onProject(p.path)
                }}
              >
                <span className="grow ellipsis">{p.name}</span>
                <span className="tiny muted ellipsis" data-no-i18n>
                  {p.path}
                </span>
              </Button>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}

export function FileChips({
  files,
  onRemove,
  onReplace
}: {
  files: string[]
  onRemove: (file: string) => void
  onReplace?: (from: string, to: string) => void
}) {
  const [mark, setMark] = useState<{ path: string; src: string } | undefined>()
  if (!files.length) return null
  return (
    <div className="file-chips">
      {files.map((f) => {
        const name = f.split(/[\\/]/).pop()
        return (
          <span key={f} className="badge" title={f}>
            <Paperclip size={11} /> <AttachmentName file={f} />
            {onReplace && isImagePath(f) && (
              <button
                type="button"
                onClick={() => void attempt(async () => setMark({ path: f, src: await api.imageDataUrl(f) }))}
                className="file-chip-mark"
                aria-label={`${tr('Oznacz')} ${name}`}
              >
                {tr('Oznacz')}
              </button>
            )}
            <button type="button" onClick={() => onRemove(f)} aria-label={`Usuń ${name}`}>
              <X size={11} />
            </button>
          </span>
        )
      })}
      {mark && onReplace && (
        <ImageAnnotate
          title={tr('Oznacz obraz')}
          src={mark.src}
          onClose={() => setMark(undefined)}
          onSave={(dataUrl) =>
            void attempt(async () => {
              const raw = dataUrl.replace(/^data:image\/png;base64,/, '')
              const next = await api.attachmentSave(annotatedName(mark.path), raw)
              onReplace(mark.path, next)
              setMark(undefined)
            })
          }
        />
      )}
    </div>
  )
}

export const droppedPaths = (e: React.DragEvent): string[] =>
  Array.from(e.dataTransfer.files)
    .map((f) => window.skribly?.pathForFile(f) || '')
    .filter(Boolean)

export function SessionClock({ since }: { since?: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!since) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [since])
  if (!since) return null
  return (
    <span className="tb-stat" title="Czas sesji">
      <Clock size={12} /> {formatDuration(now - since)}
    </span>
  )
}

const SUBAGENT_STATE: Record<SubagentRun['state'], string> = {
  working: 'pracuje',
  background: 'uruchomiony w tle',
  done: 'skończył',
  failed: 'zakończył się błędem',
  stopped: 'przerwany'
}

function SubagentList({ list }: { list: SubagentRun[] }) {
  return (
    <ul className="todo-stat subagent-list" aria-label={tr('Subagenci tej sesji')}>
      {subagentOrder(list).map((s) => (
        <li key={s.id} className={`todo-stat-item subagent-item is-${s.state}`}>
          <span className="todo-stat-mark" aria-hidden="true" />
          <span className="todo-stat-text">
            <span translate="no">{s.title}</span>
            <span className="tiny muted subagent-meta">
              {s.kind && s.kind !== s.title && <span translate="no">{s.kind} · </span>}
              {tr(SUBAGENT_STATE[s.state])}
              {s.startedAt && s.endedAt ? ` · ${formatDuration(s.endedAt - s.startedAt)}` : ''}
              {s.startedAt && s.state === 'working' ? ` · ${ago(new Date(s.startedAt).toISOString())}` : ''}
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}

export function SubagentStat({ count, running, list }: { count: number; running?: number; list?: SubagentRun[] }) {
  if (list?.length)
    return (
      <Popover
        label="Subagenci tej sesji"
        shown={running ? `${count} · ${running} ${tr('pracuje')}` : String(count)}
        width={340}
        active={Boolean(running)}
        button={
          <>
            <Bot size={12} /> {count}
            {running ? ` · ${running} ${tr('pracuje')}` : ''}
          </>
        }
      >
        {() => <SubagentList list={list} />}
      </Popover>
    )
  if (!count) return null
  return (
    <span
      className={`tb-stat ${running ? 'live' : ''}`}
      title={running ? `Subagenci: ${count}, w tym ${running} teraz pracuje` : `Subagenci w tej sesji: ${count}`}
    >
      <Bot size={12} /> {count}
      {running ? ` · ${running} pracuje` : ''}
    </span>
  )
}

export function ContextStat({ tokens, window }: { tokens?: number; window?: number }) {
  const compactAt = useApp((s) => s.settings?.compactAt ?? 0)
  if (!tokens) return null
  const percent = contextFill(tokens, window)
  const large = overCompactThreshold(tokens, compactAt, window)
  const title =
    percent !== undefined
      ? tr('Kontekst rozmowy: {0} tokenów · {1}% okna')
          .replace('{0}', tokens.toLocaleString())
          .replace('{1}', String(percent))
      : tr('Kontekst rozmowy: {0} tokenów').replace('{0}', tokens.toLocaleString())
  return (
    <span className={`tb-stat${large ? ' warn' : ''}`} title={title}>
      <Gauge size={12} /> {formatTokens(tokens)}
      {percent !== undefined ? ` · ${percent}%` : ''}
    </span>
  )
}

const TODO_STATUS: Record<AgentTodo['status'], string> = {
  pending: 'do zrobienia',
  in_progress: 'w toku',
  completed: 'zrobione',
  cancelled: 'anulowane'
}

export function TaskListStat({ todos }: { todos?: AgentTodo[] }) {
  if (!todos?.length) return null
  const { done, total, running } = todoProgress(todos)
  return (
    <Popover
      label="Lista zadań agenta"
      shown={`${done}/${total}`}
      width={320}
      button={
        <>
          <ListTodo size={12} /> {done}/{total}
        </>
      }
      active={running > 0}
    >
      {() => (
        <ul className="todo-stat">
          {todos.map((todo) => (
            <li key={todo.id ?? `${todo.status}:${todo.content}`} className={`todo-stat-item is-${todo.status}`}>
              <span className="todo-stat-mark" aria-label={tr(TODO_STATUS[todo.status])} />
              <span className="todo-stat-text">
                {todo.status === 'in_progress' && todo.activeForm ? todo.activeForm : todo.content}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Popover>
  )
}

export function RemoteButton({ onClick, busy }: { onClick: () => void; busy?: boolean }) {
  return (
    <Tooltip content="Steruj tą sesją z telefonu albo z claude.ai/code">
      <Button variant="ghost" size="sm" onPress={onClick} isDisabled={busy} aria-label="Remote Control">
        {busy ? <Spinner /> : <Smartphone size={13} />} <span className="tb-label">Remote</span>
      </Button>
    </Tooltip>
  )
}
