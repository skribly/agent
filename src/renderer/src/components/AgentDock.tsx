/*
 * This component provides the docked agent conversation panel.
 * It manages project conversations, agent selection, history, and panel resizing.
 *
 * The right-hand agent panel, open over any view like a chat in an editor. Each project keeps its own
 * conversations, and they survive a restart with the other chats. Its width is a setting (panels.dockWidth): dragging
 * the edge saves it when the drag ends, and Settings → Layout and shortcuts sets or resets it. Picking another agent
 * keeps the same thread and hands it the transcript of what was said; it does not start a new chat. Without a
 * project, **Czat bez projektu** opens a scratch chat in an empty folder under the app data folder
 * (src/shared/scratch-chat.ts); the composer can attach it to a project later. Scratch chats stay in the panel's
 * history menu next to the project's own chats, so one started without a project can be attached once a project is
 * open. After a confirmation, the scratch folders no chat uses any more can be removed. An archived chat is not listed
 * here; the archive is in the Agents view. The button with the folder opens the list of the agents' own chats
 * (AgentChats.tsx) in place of the conversation. A chat opened from there in a folder that is no project of the app has no
 * project and is shown like a scratch chat, with the name of its folder.
 */
import {
  Archive,
  Check,
  ChevronDown,
  FolderSearch,
  History,
  PanelRightClose,
  Plus,
  RefreshCw,
  Trash2
} from 'lucide-react'
import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import type { AgentId } from '@shared/types'
import { DEFAULT_PREFERENCES, DOCK_WIDTH } from '@shared/preferences'
import { scratchTitle } from '@shared/scratch-chat'
import { attempt, useApp } from '../store/app'
import { archiveSession } from '../store/archive'
import { regenerateTitle, useChats, type Chat } from '../store/chats'
import { ChatApproval, ChatComposer, ChatThread } from './AgentChat'
import { Popover } from './AgentToolbar'
import { AgentChats } from './AgentChats'
import { ChatBookmarks } from './ChatBookmarks'
import { ChatExport } from './ChatExport'
import { ChatProjectMenu } from './ChatProjectMenu'
import { InstallButton } from './Install'
import { AgentAvatar, AGENT_NAMES, Empty, Spinner } from './ui'
import { api } from '../lib/api'
import { tr } from '../i18n'
import { Confirm } from './code/Confirm'
import { Button, IconButton } from '@skribly/ui/actions'

export const dockWidth = (): number =>
  useApp.getState().settings?.panels.dockWidth ?? DEFAULT_PREFERENCES.panels.dockWidth

export function AgentMenu({
  agent,
  onPick,
  disabled
}: {
  agent: AgentId
  onPick: (id: AgentId) => void
  disabled?: boolean
}) {
  const agents = useApp((s) => s.agents)
  return (
    <Popover
      label="Wybierz agenta"
      shown={AGENT_NAMES[agent]}
      width={270}
      button={
        <>
          <AgentAvatar id={agent} size={18} /> <strong className="ellipsis">{AGENT_NAMES[agent]}</strong>{' '}
          <ChevronDown size={12} />
        </>
      }
    >
      {(close) => (
        <div className="tb-commands">
          {agents.map((a) => (
            <div key={a.id} className={`tb-item ${a.id === agent ? 'on' : ''}`}>
              <button
                type="button"
                className="tb-row"
                disabled={disabled || !a.installed}
                onClick={() => (onPick(a.id), close())}
              >
                <AgentAvatar id={a.id} size={16} />
                <span className="grow ellipsis">{a.name}</span>
              </button>
              {a.id === agent && <Check size={13} />}
              {!a.installed && <InstallButton tool={a.id} small label="Zainstaluj" />}
            </div>
          ))}
        </div>
      )}
    </Popover>
  )
}

const folderName = (cwd: string): string => cwd.split(/[\\/]/).findLast(Boolean) || cwd

function HistoryMenu({
  chats,
  current,
  onPick,
  onMore
}: {
  chats: Chat[]
  current?: string
  onPick: (id: string) => void
  onMore: () => void
}) {
  const close = useChats((s) => s.close)
  const settings = useApp((s) => s.settings)
  return (
    <Popover label="Rozmowy w tym projekcie" width={280} button={<History size={14} />}>
      {(hide) => (
        <>
          {chats.length ? (
            <div className="tb-commands">
              {chats.map((c) => (
                <div key={c.id} className={`tb-item ${c.id === current ? 'on' : ''}`}>
                  <button type="button" className="tb-row" onClick={() => (onPick(c.id), hide())}>
                    <AgentAvatar id={c.agent} size={16} />
                    <span className="grow ellipsis">{c.title}</span>
                    {c.scratch && <span className="tiny muted">bez projektu</span>}
                    {!c.scratch && !c.projectId && (
                      <span className="tiny muted ellipsis" translate="no" title={c.cwd}>
                        {folderName(c.cwd)}
                      </span>
                    )}
                  </button>
                  {settings?.shortText && c.messages.some((m) => m.role === 'user') ? (
                    <button
                      type="button"
                      className="tb-icon"
                      onClick={() =>
                        void regenerateTitle(c.id).then((ok) => {
                          if (!ok) useApp.getState().toast('info', tr('Nie udało się utworzyć tytułu.'))
                          return undefined
                        })
                      }
                      aria-label={`Utwórz tytuł ponownie: ${c.title}`}
                      title="Utwórz tytuł ponownie"
                    >
                      <RefreshCw size={12} />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="tb-icon"
                    onClick={() => void attempt(() => archiveSession(c.id))}
                    aria-label={`Przenieś do archiwum: ${c.title}`}
                    title="Przenieś do archiwum"
                  >
                    <Archive size={12} />
                  </button>
                  <button
                    type="button"
                    className="tb-icon"
                    onClick={() => close(c.id)}
                    aria-label={`Usuń rozmowę ${c.title}`}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="tb-empty">Nie ma jeszcze rozmów.</div>
          )}
          <button type="button" className="tb-more" onClick={() => (hide(), onMore())}>
            <FolderSearch size={14} /> Czaty Claude Code i innych agentów…
          </button>
        </>
      )}
    </Popover>
  )
}

export function AgentDock({ onClose, onResize }: { onClose: () => void; onResize: (width: number) => void }) {
  const { projects, projectId, agents } = useApp()
  const all = useChats((s) => s.chats)
  const chats = useMemo(() => all.filter((c) => !c.archived), [all])
  const loaded = useChats((s) => s.loaded)
  const { open, load } = useChats()
  const project = projects.find((p) => p.id === projectId)
  const own = useMemo(
    () => (projectId ? chats.filter((c) => c.dock && c.projectId === projectId) : []),
    [chats, projectId]
  )
  const mine = useMemo(
    () => [...own, ...chats.filter((c) => c.dock && (c.scratch === true || !c.projectId))],
    [chats, own]
  )
  const [selected, setSelected] = useState<string>()
  const [cleanOpen, setCleanOpen] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const pick = (id: string | undefined) => {
    setBrowsing(false)
    setSelected(id)
  }
  const cleanScratch = () =>
    attempt(async () => {
      const inUse = all.filter((c) => c.scratch).map((c) => c.cwd)
      const n = await api.scratchClean(inUse)
      useApp.getState().toast('ok', tr('Usunięto foldery szkiców: {0}.').replace('{0}', String(n)))
    })
  const focusId = useChats((s) => s.focusId)
  const clearFocus = useChats((s) => s.clearFocus)
  const chat = mine.find((c) => c.id === selected) || own.at(-1) || mine.at(-1)
  const firstAgent = agents.find((a) => a.installed)?.id

  const focusPending = Boolean(focusId && mine.some((c) => c.id === focusId))
  if (focusPending && (browsing || focusId !== selected)) pick(focusId)
  useEffect(() => void load(), [load])
  useEffect(() => {
    if (focusPending && focusId === selected) clearFocus()
  }, [focusPending, focusId, selected, clearFocus])

  const projectQuote = useChats((s) => s.projectQuote)
  const quoteChat = chat && !chat.scratch ? chat : own.at(-1)
  const quoteChatId = projectQuote && projectQuote.projectId === projectId ? quoteChat?.id : undefined
  useEffect(() => {
    if (quoteChatId) useChats.getState().deliverQuote(quoteChatId)
  }, [quoteChatId])

  const openChat = (agent: AgentId): string | undefined => {
    if (!project) return
    return open({
      agent,
      cwd: project.path,
      projectId: project.id,
      title: `${AGENT_NAMES[agent]} ${own.filter((c) => c.agent === agent).length + 1}`,
      allowEdits: true,
      permissionMode: project.config.defaultPermissionMode,
      dock: true
    })
  }

  const start = (agent: AgentId) => {
    setBrowsing(false)
    if (!project) return void startScratch(agent)
    const id = openChat(agent)
    if (id) setSelected(id)
  }

  const startScratch = (agent: AgentId | undefined) =>
    attempt(async () => {
      if (!agent) throw new Error('Zainstaluj agenta w widoku Agenci, a tu pojawi się rozmowa.')
      const cwd = await api.scratchDir()
      const id = open({
        agent,
        cwd,
        title: scratchTitle(mine.filter((c) => c.scratch).length + 1),
        allowEdits: true,
        dock: true,
        scratch: true
      })
      setSelected(id)
    })

  const startFirst = useEffectEvent((agent: AgentId) => void openChat(agent))
  const hasProject = Boolean(project)
  useEffect(() => {
    if (loaded && hasProject && !own.length && firstAgent) startFirst(firstAgent)
  }, [loaded, hasProject, own.length, firstAgent])

  const changeAgent = (agent: AgentId) => {
    if (!chat) return start(agent)
    if (agent === chat.agent) return
    if (chat.busy) return useApp.getState().toast('info', 'Poczekaj, aż agent skończy odpowiedź.')
    useChats.getState().switchAgent(chat.id, agent)
  }

  const beginResize = (e: React.PointerEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = dockWidth()
    let width = startWidth
    document.body.classList.add('resizing')
    document.body.style.cursor = 'col-resize'
    const move = (ev: PointerEvent) => {
      width = Math.min(DOCK_WIDTH.max, Math.max(DOCK_WIDTH.min, startWidth + startX - ev.clientX))
      onResize(width)
    }
    const up = () => {
      const { settings, saveSettings } = useApp.getState()
      if (settings && width !== startWidth)
        void attempt(() => saveSettings({ panels: { ...settings.panels, dockWidth: width } }))
      document.body.classList.remove('resizing')
      document.body.style.cursor = ''
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <aside className="dock" aria-label="Panel agenta">
      <div
        className="dock-grip"
        role="separator"
        aria-orientation="vertical"
        aria-label="Zmień szerokość panelu"
        onPointerDown={beginResize}
      />
      <div className="dock-head">
        {chat ? <AgentMenu agent={chat.agent} onPick={changeAgent} disabled={chat.busy} /> : <strong>Agent</strong>}
        <span className="grow" />
        {chat && <ChatBookmarks chat={chat} />}
        {chat && <ChatExport chat={chat} />}
        {chat && <ChatProjectMenu chat={chat} />}
        <HistoryMenu chats={mine} current={chat?.id} onPick={pick} onMore={() => setBrowsing(true)} />
        <IconButton
          label="Czaty Claude Code i innych agentów"
          size="sm"
          aria-pressed={browsing}
          onPress={() => setBrowsing(!browsing)}
        >
          <FolderSearch size={14} />
        </IconButton>
        <IconButton label="Nowa rozmowa" size="sm" isDisabled={!chat} onPress={() => chat && start(chat.agent)}>
          <Plus size={14} />
        </IconButton>
        <IconButton label="Zamknij panel" size="sm" onPress={onClose}>
          <PanelRightClose size={14} />
        </IconButton>
      </div>
      {browsing ? (
        <AgentChats onClose={() => setBrowsing(false)} />
      ) : !project && !chat ? (
        <Empty
          icon={<Plus />}
          title="Wybierz projekt"
          text="Agent pracuje w katalogu projektu. Dodaj go albo sklonuj z linku — albo zacznij czat bez projektu i przypnij go później."
        >
          <Button isDisabled={!firstAgent} onPress={() => void startScratch(firstAgent)}>
            Czat bez projektu
          </Button>
          <Button variant="outline" onPress={() => setBrowsing(true)}>
            Czaty Claude Code i innych agentów
          </Button>
          <Button variant="outline" onPress={() => setCleanOpen(true)}>
            Usuń nieużywane foldery szkiców
          </Button>
          <Button onPress={() => useApp.getState().set({ cloneOpen: true })}>Sklonuj z linku…</Button>
          <Button
            variant="outline"
            onPress={() =>
              void attempt(async () => {
                const p = await api.projectAdd()
                if (p) {
                  await useApp.getState().refreshProjects()
                  useApp.getState().setProject(p.id)
                }
              })
            }
          >
            Dodaj folder…
          </Button>
        </Empty>
      ) : !chat && !agents.length ? (
        <div className="empty">
          <Spinner />
        </div>
      ) : !chat ? (
        <Empty
          icon={<Plus />}
          title="Nie ma zainstalowanego agenta"
          text="Zainstaluj agenta w widoku Agenci, a tu pojawi się rozmowa."
        />
      ) : (
        <>
          <ChatThread chat={chat} />
          <ChatApproval chat={chat} />
          <ChatComposer key={chat.id} chat={chat} />
        </>
      )}
      {cleanOpen && (
        <Confirm
          spec={{
            title: 'Usuń nieużywane foldery szkiców',
            text: 'Usuwa foldery czatów bez projektu z folderu danych aplikacji, których nie używa już żaden czat, razem z plikami, które zapisał w nich agent.',
            action: 'Usuń',
            danger: true,
            run: () => void cleanScratch()
          }}
          onClose={() => setCleanOpen(false)}
        />
      )}
    </aside>
  )
}
