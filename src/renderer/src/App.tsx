/*
 * This component defines the main application shell and its project navigation.
 * It loads views, controls global overlays, and connects shared application state.
 * The interface language is applied by translating the rendered DOM. Sessions from the CLI, pipelines or a restart
 * join the list. A notification is raised only for what is not visible: a pane outside the current tab or another
 * view. The system theme mode picks the day or night theme from the system setting.
 * The person's settings decide the view at start (the last one is remembered in this browser profile; a view opened
 * before the settings arrive is kept), whether the
 * agent panel opens, the shortcuts of the palette, the agent panel, the inbox and the views, whether a session out of
 * sight raises a message, and the accent, density, font and sidebar width applied with the theme. The title bar with
 * its language select is the layout's topbar, so it is on every view. At start the agent panel width of an older
 * version moves from localStorage into the settings once.
 */
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  CircleAlert,
  Cloud,
  Contrast,
  Download,
  EyeOff,
  FolderPlus,
  GitBranch,
  Link2,
  Menu as MenuIcon,
  Moon,
  PanelRight,
  RefreshCw,
  Search,
  Sun
} from 'lucide-react'
import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from 'react'
import { AgentDock, dockWidth } from './components/AgentDock'
import { AppSidebar } from './components/AppSidebar'
import { AttentionAnnouncer } from './components/AttentionInbox'
import { LeftSessionsAlarm } from './components/LeftSessions'
import { SessionParkAlarms } from './components/SessionParkAlarms'
import { LabelManager } from './components/Labels'
import { CloneRepo } from './components/CloneRepo'
import { StopAgents } from './components/StopAgents'
import { Logo } from './components/Logo'
import { Palette } from './components/Palette'
import { CutTextHint } from './components/CutTextHint'
import { Toasts } from './components/Toasts'
import { Tour } from './components/Tour'
import { HelpMenu, ThemeToggle, THEME_MODES, useThemeMode } from './components/TitleActions'
import { TitleLimits } from './components/PlanLimits'
import { HandOverNotice } from './components/HandOverNotice'
import { SessionWarningHost } from './components/SessionWarnings'
import { InstallHost } from './components/Install'
import { RemoveProjectButton, RemoveProjectHost } from './components/RemoveProject'
import { openSettingsSection } from './lib/settings-section'
import { formatShortcut, inTextField } from './lib/shortcuts'
import { Spinner } from './components/ui'
import { DockerStatus } from './components/DockerStatus'
import { HarnessStatusBar } from './components/HarnessStatusBar'
import { api, isDemo, isMac, on, platform } from './lib/api'
import { openDeepLink } from './lib/deep-link-open'
import {
  DEFAULT_PREFERENCES,
  legacyDockWidth,
  LEGACY_DOCK_WIDTH_KEY,
  matchesShortcut,
  startView
} from '@shared/preferences'
import { activeProjects } from '@shared/project-archive'
import { useAppearance } from './lib/appearance'
import { NAV } from './nav'
import { attempt, useApp, type ViewId } from './store/app'
import { useLayout } from './store/layout'
import { isUnseen, useChats } from './store/chats'
import { isPaneVisible, visiblePaneIds } from './lib/visible-panes'
import { norm } from './lib/session-plan'
import { nextWaitingSession } from '@shared/next-waiting'
import { isAway } from '@shared/session-park'
import { byUrgency } from './components/AgentOverview'
import { Home } from './views/Home'
import { tr } from './i18n/current'
import { useI18n, useLanguage } from './i18n'
import { LanguageBanner } from './i18n/LanguageBanner'
import { LanguageSelect } from './i18n/LanguagePicker'
import { Button, IconButton, ToggleButton } from '@skribly/ui/actions'
import { AppLayout, useAppLayout } from '@skribly/ui/shell'
import { Tooltip } from '@skribly/ui/overlays'

const Agents = lazy(() => import('./views/Agents'))
const Tasks = lazy(() => import('./views/Tasks'))
const Code = lazy(() => import('./views/Code'))
const Pipelines = lazy(() => import('./views/Pipelines'))
const Skills = lazy(() => import('./views/Skills'))
const Audits = lazy(() => import('./views/Audits'))
const Browser = lazy(() => import('./views/Browser'))
const Docker = lazy(() => import('./views/Docker'))
const Plugins = lazy(() => import('./views/Plugins'))
const Themes = lazy(() => import('./views/Themes'))
const SettingsView = lazy(() => import('./views/Settings'))
const Help = lazy(() => import('./views/Help'))
const Worktrees = lazy(() => import('./views/Worktrees'))
const Resources = lazy(() => import('./views/Resources'))
const Work = lazy(() => import('./views/Work'))
const Plan = lazy(() => import('./views/Plan'))
const Documents = lazy(() => import('./views/Documents'))
const Extend = lazy(() => import('./views/Extend'))

const VIEWS: Record<ViewId, React.ComponentType> = {
  home: Home,
  agents: Agents,
  tasks: Tasks,
  code: Code,
  pipelines: Pipelines,
  skills: Skills,
  audits: Audits,
  browser: Browser,
  docker: Docker,
  claude: Plugins,
  themes: Themes,
  settings: SettingsView,
  help: Help,
  worktrees: Worktrees,
  resources: Resources,
  work: Work,
  plan: Plan,
  documents: Documents,
  extend: Extend
}

function ProjectPicker() {
  const { projects, projectId, setProject, refreshProjects } = useApp()
  const project = projects.find((p) => p.id === projectId)
  const [open, setOpen] = useState(false)
  return (
    <div className="project-picker" style={{ position: 'relative' }} data-tour="project">
      <Button variant="outline" size="sm" onPress={() => setOpen(!open)} aria-haspopup="listbox">
        <span className="status-dot" style={{ background: project?.color }} />
        <span className="ellipsis" style={{ maxWidth: 200 }}>
          {project?.name || 'Wybierz projekt'}
        </span>
        <ChevronDown />
      </Button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setOpen(false)} />
          <div
            className="card"
            role="listbox"
            style={{
              position: 'absolute',
              top: 32,
              insetInlineStart: 0,
              zIndex: 41,
              width: 320,
              padding: 6,
              boxShadow: 'var(--shadow)'
            }}
          >
            {activeProjects(projects, projectId).map((p) => (
              <div
                key={p.id}
                className={`list-item ${p.id === projectId ? 'active' : ''}`}
                onClick={() => {
                  setProject(p.id)
                  useLayout.getState().openWorkspace(norm(p.path))
                  setOpen(false)
                }}
              >
                <span className="status-dot" style={{ background: p.color }} />
                <div className="grow">
                  <div className="ellipsis">{p.name}</div>
                  <div className="meta ellipsis">{p.path}</div>
                </div>
                <RemoveProjectButton project={p} onAsk={() => setOpen(false)} />
              </div>
            ))}
            <div className="sep" style={{ margin: '6px 0' }} />
            <div
              className="list-item"
              onClick={() =>
                void attempt(async () => {
                  const added = await api.projectAdd()
                  if (added) {
                    await refreshProjects()
                    setProject(added.id)
                  }
                  setOpen(false)
                })
              }
            >
              <FolderPlus size={16} /> Dodaj projekt…
            </div>
            <div className="list-item" onClick={() => (setOpen(false), useApp.getState().set({ cloneOpen: true }))}>
              <Link2 size={16} /> Sklonuj z linku…
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function StatusBar() {
  const { update, info, projectId } = useApp()
  const themeMode = useThemeMode()
  const releaseUrl = update.releaseUrl
  const [loaded, setLoaded] = useState({ id: projectId, name: '' })
  const branch = loaded.id === projectId ? loaded.name : ''
  useEffect(() => {
    if (!projectId) return undefined
    let alive = true
    const load = () =>
      api
        .gitStatus(projectId)
        .then((s) => alive && setLoaded({ id: projectId, name: s.isRepo ? s.branch : '' }))
        .catch(() => undefined)
    void load()
    const t = setInterval(load, 15_000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [projectId])
  return (
    <div className="statusbar" data-tour="statusbar">
      {branch && (
        <span className="item">
          <GitBranch size={13} /> {branch}
        </span>
      )}
      <HarnessStatusBar />
      {info?.cdpEndpoint && (
        <span className="item" title="Agenci mogą sterować przeglądarką podglądu przez Chrome DevTools Protocol">
          <Cloud size={13} /> CDP {info.cdpEndpoint.replace('http://', '')}
        </span>
      )}
      <DockerStatus />
      <span className="grow" />
      {update.status === 'downloading' && (
        <span className="item">
          <Download size={13} /> Pobieranie {update.version} {update.progress ?? 0}%
        </span>
      )}
      {update.status === 'ready' && (
        <span className="item clickable" style={{ color: 'var(--accent)' }} onClick={() => void api.updateInstall()}>
          <RefreshCw size={13} /> Wersja {update.version} gotowa — uruchom ponownie
        </span>
      )}
      {update.status === 'manual' && releaseUrl && (
        <button
          type="button"
          className="item clickable"
          style={{ color: 'var(--accent)' }}
          onClick={() =>
            update.command
              ? openSettingsSection('updates', useApp.getState().setView)
              : void api.openExternal(releaseUrl)
          }
        >
          <Download size={13} /> Nowa wersja do pobrania
        </button>
      )}
      {update.status === 'error' && (
        <button
          type="button"
          className="item clickable"
          title={update.message}
          onClick={() => openSettingsSection('updates', useApp.getState().setView)}
        >
          <CircleAlert size={13} /> Nie sprawdzono aktualizacji
        </button>
      )}
      <button
        className="status-pill"
        onClick={themeMode.cycle}
        title="Kliknij, aby przełączyć: dzień → noc → wysoki kontrast → jak system"
      >
        {themeMode.resolved === 'contrast' ? (
          <Contrast size={12} />
        ) : themeMode.dark ? (
          <Moon size={12} />
        ) : (
          <Sun size={12} />
        )}{' '}
        {themeMode.mode === 'system'
          ? `Auto · ${themeMode.resolved === 'contrast' ? 'kontrast' : themeMode.dark ? 'noc' : 'dzień'}`
          : THEME_MODES.find((m) => m.id === themeMode.mode)?.label}
      </button>
      <span className="item">
        Skribly {info?.version}
        {isDemo ? ' · demo' : ''}
      </span>
    </div>
  )
}

function NavToggle() {
  const layout = useAppLayout()
  const view = useApp((s) => s.view)
  const setNavOpen = layout?.setNavOpen
  const closeNav = useEffectEvent(() => setNavOpen?.(false))
  useEffect(() => {
    if (view) closeNav()
  }, [view])
  return (
    <ToggleButton
      variant="ghost"
      size="sm"
      className="title-btn nav-toggle"
      isSelected={layout?.isNavOpen ?? false}
      onChange={(open) => setNavOpen?.(open)}
      aria-label={tr('Menu widoków')}
      aria-expanded={layout?.isNavOpen ?? false}
    >
      <MenuIcon />
    </ToggleButton>
  )
}

const VIEW_KEY = 'skribly.view'

const lastView = (): string | null => {
  try {
    return localStorage.getItem(VIEW_KEY)
  } catch {
    return null
  }
}

const rememberView = (view: string): void => {
  try {
    localStorage.setItem(VIEW_KEY, view)
  } catch {}
}

const toggleDock = () => {
  const open = !useApp.getState().dockOpen
  localStorage.setItem('skribly.dock.open', open ? '1' : '0')
  useApp.getState().set({ dockOpen: open })
}

export function App() {
  const state = useApp()
  const {
    view,
    settings,
    set,
    dockOpen,
    cloneOpen,
    stopAgentsOpen,
    labelsOpen,
    viewBack,
    viewForward,
    goViewBack,
    goViewForward
  } = state
  const [drag, setDrag] = useState<{ base: number; width: number }>()
  const savedDock = settings?.panels.dockWidth ?? dockWidth()
  const dockSize = drag && drag.base === savedDock ? drag.width : savedDock
  useAppearance()
  useLanguage(settings?.language)
  const uiLanguage = useI18n((s) => s.lang)
  const masked = settings?.maskPrivate === true

  useEffect(() => {
    const before = useApp.getState().view
    void (async () => {
      const [info, loaded, update] = await Promise.all([api.appInfo(), api.settingsGet(), api.updateState()])
      const moved = useApp.getState().view !== before
      const first = startView(loaded.startupView, lastView(), (id) => id in VIEWS) as ViewId
      const opened = moved ? useApp.getState().view : first
      set({ info, settings: loaded, view: opened })
      if (useApp.getState().update.status === 'idle') set({ update })
      const legacyWidth = legacyDockWidth(localStorage.getItem(LEGACY_DOCK_WIDTH_KEY), loaded.panels.dockWidth)
      localStorage.removeItem(LEGACY_DOCK_WIDTH_KEY)
      if (legacyWidth !== undefined)
        void attempt(() => useApp.getState().saveSettings({ panels: { ...loaded.panels, dockWidth: legacyWidth } }))
      if (loaded.panels.dockAtStart !== 'last') set({ dockOpen: loaded.panels.dockAtStart === 'open' })
      await useApp.getState().refreshProjects()
      const saved = localStorage.getItem('skribly.project')
      if (saved && activeProjects(useApp.getState().projects).some((p) => p.id === saved))
        useApp.getState().setProject(saved)
      else {
        const policy = await api.agentPolicy(useApp.getState().projectId).catch(() => undefined)
        if (policy) set({ policy })
      }
      void api.attentionList().then((a) => set({ attention: a.entries, attentionCount: a.count }))
      void api
        .sessionParks()
        .then((parks) => set({ parks }))
        .catch(() => undefined)
      void api
        .sessionWindows()
        .then((sessionWindows) => set({ sessionWindows }))
        .catch(() => undefined)
      await Promise.all([
        useApp.getState().refreshTerminals(),
        useApp.getState().refreshAgents(),
        useLayout.getState().load()
      ])
      set({ ready: true })
      void api
        .deepLinkTake()
        .then((link) => link && openDeepLink(link))
        .catch(() => undefined)
      if (!loaded.tourDone) setTimeout(() => set({ tourOpen: true }), 900)
    })()
    const offs = [
      on('term:status', (t) => {
        const list = useApp.getState().terminals
        set({ terminals: list.some((x) => x.id === t.id) ? list.map((x) => (x.id === t.id ? t : x)) : [...list, t] })
      }),
      on('term:attention', ({ id, status }) => {
        const { terminals, sessionWindows } = useApp.getState()
        const visible = isPaneVisible(id) || sessionWindows.includes(id)
        if (visible) return
        const t = terminals.find((x) => x.id === id)
        if (t && !t.hidden && useApp.getState().settings?.notifyEvents.toasts !== false)
          useApp
            .getState()
            .toast(
              status === 'blocked' ? 'error' : 'info',
              status === 'blocked' ? `${t.title} czeka na Twoją decyzję.` : `${t.title} skończył turę.`
            )
      }),
      on('chat:event', ({ chatId, event }) => {
        if (event.t !== 'done' || isPaneVisible(chatId)) return
        const chat = useChats.getState().chats.find((c) => c.id === chatId)
        if (chat && isUnseen(chat) && useApp.getState().settings?.notifyEvents.toasts !== false)
          useApp
            .getState()
            .toast(
              chat.failed ? 'error' : 'info',
              chat.failed ? `${chat.title}: ${tr('zakończył się błędem')}` : `${chat.title} skończył turę.`
            )
      }),
      on('attention:update', (a) => set({ attention: a.entries, attentionCount: a.count })),
      on('park:update', (parks) => set({ parks })),
      on('session:windows', (sessionWindows) => set({ sessionWindows })),
      on('update:state', (u) => set({ update: u })),
      on('worktree:setup', (r) =>
        useApp
          .getState()
          .toast(
            r.ok ? 'ok' : 'error',
            r.ok ? 'Przygotowanie worktree zakończone.' : `Przygotowanie worktree nie powiodło się (${r.message}).`
          )
      ),
      on('notify:inbox', () => set({ view: 'agents', inboxOpen: true })),
      on('notify:click', (p) => set({ view: 'agents', focusTerminal: p.terminalId })),
      on('deeplink:task', (p) => openDeepLink(p)),
      on('tray:open', (p) => {
        if (p.projectId && useApp.getState().projects.some((x) => x.id === p.projectId)) {
          useApp.getState().setProject(p.projectId)
          set({ view: 'agents' })
        } else if (p.view) set({ view: p.view })
      })
    ]
    let reported = ''
    const report = () => {
      const ids = visiblePaneIds()
      const key = ids.join(',')
      if (key === reported) return
      reported = key
      void api.termVisible(ids).catch(() => undefined)
    }
    report()
    const unsubs = [useApp.subscribe(report), useLayout.subscribe(report)]
    return () => {
      offs.forEach((o) => o())
      unsubs.forEach((o) => o())
    }
  }, [set])

  useEffect(() => useApp.subscribe((s, before) => s.view !== before.view && rememberView(s.view)), [])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey
      const keys = useApp.getState().settings?.shortcuts ?? DEFAULT_PREFERENCES.shortcuts
      if (matchesShortcut(e, keys.palette, isMac) || matchesShortcut(e, 'mod+shift+p', isMac)) {
        e.preventDefault()
        set({ paletteOpen: !useApp.getState().paletteOpen })
      }
      if (matchesShortcut(e, keys.dock, isMac)) {
        e.preventDefault()
        toggleDock()
      }
      if (matchesShortcut(e, keys.inbox, isMac)) {
        e.preventDefault()
        set({ view: 'agents', inboxOpen: true })
      }
      if (keys.viewDigits && meta && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key) && NAV[Number(e.key) - 1]) {
        e.preventDefault()
        useApp.getState().setView(NAV[Number(e.key) - 1].id)
      }
      if (
        e.altKey &&
        e.shiftKey &&
        !meta &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        !inTextField(e.target)
      ) {
        e.preventDefault()
        if (e.key === 'ArrowLeft') useApp.getState().goViewBack()
        else useApp.getState().goViewForward()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [set])

  useEffect(() => {
    const next = (e: Event) => {
      const from = (e as CustomEvent<{ from?: string }>).detail?.from
      const { terminals, parks } = useApp.getState()
      const id = nextWaitingSession(byUrgency(terminals), (x) => isAway(parks[x], Date.now()), from)
      if (!id) return useApp.getState().toast('info', 'Żadna inna sesja nie czeka na Ciebie.')
      set({ view: 'agents', inboxOpen: false, focusTerminal: id })
    }
    window.addEventListener('skribly:next-waiting', next)
    return () => window.removeEventListener('skribly:next-waiting', next)
  }, [set])

  const mainRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = mainRef.current
    if (!el) return
    const mark = (): void => {
      const w = el.clientWidth
      el.toggleAttribute('data-lt1000', w < 1000)
      el.toggleAttribute('data-lt760', w < 760)
      el.toggleAttribute('data-lt560', w < 560)
    }
    mark()
    const ro = new ResizeObserver(mark)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const View = VIEWS[view]
  const shortcuts = settings?.shortcuts ?? DEFAULT_PREFERENCES.shortcuts

  const titlebar = (
    <header className="titlebar">
      <NavToggle />
      <IconButton
        label="Wstecz"
        variant="ghost"
        size="sm"
        className="title-btn"
        isDisabled={viewBack.length === 0}
        onPress={() => goViewBack()}
      >
        <ArrowLeft />
      </IconButton>
      <IconButton
        label="Dalej"
        variant="ghost"
        size="sm"
        className="title-btn"
        isDisabled={viewForward.length === 0}
        onPress={() => goViewForward()}
      >
        <ArrowRight />
      </IconButton>
      <div className="brand">
        <Logo />
        Skribly <small>Agent</small>
      </div>
      <ProjectPicker />
      <span className="spacer" />
      <button className="search-trigger" onClick={() => set({ paletteOpen: true })} data-tour="palette">
        <Search size={14} /> <span className="search-label">Szukaj albo uruchom…</span>{' '}
        <kbd>{formatShortcut(shortcuts.palette)}</kbd>
      </button>
      <span className="spacer" />
      <TitleLimits />
      <div className="title-actions" data-tour="title-actions">
        {masked && (
          <Tooltip content="Dane prywatne są ukryte. Kliknij, żeby je pokazać">
            <ToggleButton
              variant="ghost"
              size="sm"
              className="title-btn"
              isSelected
              onChange={() => void attempt(() => state.saveSettings({ maskPrivate: false }))}
              aria-label="Ukrywanie danych prywatnych"
            >
              <EyeOff />
            </ToggleButton>
          </Tooltip>
        )}
        <Tooltip content={`Panel agenta (${formatShortcut(shortcuts.dock)})`}>
          <ToggleButton
            variant="ghost"
            size="sm"
            className="title-btn"
            isSelected={dockOpen}
            onChange={toggleDock}
            aria-label="Panel agenta"
            data-tour="dock"
          >
            <PanelRight />
          </ToggleButton>
        </Tooltip>
        <LanguageSelect
          variant="toolbar"
          value={settings?.language || 'pl'}
          onChange={(language) => void attempt(() => state.saveSettings({ language }))}
          onTranslate={() => {
            localStorage.setItem('skribly.settings', 'language')
            state.setView('settings')
            window.dispatchEvent(new CustomEvent('skribly:settings-section', { detail: 'language' }))
          }}
        />
        <ThemeToggle />
        <HelpMenu />
      </div>
    </header>
  )

  return (
    <>
      <AppLayout
        className={`app platform-${platform}`}
        mainId="main-content"
        skipLinkLabel={tr('Przejdź do treści')}
        skipToNavLabel={tr('Przejdź do widoków')}
        topbar={titlebar}
        sidebar={<AppSidebar />}
        statusBar={<StatusBar />}
      >
        <div
          className={`body ${dockOpen ? 'with-dock' : ''}`}
          style={dockOpen ? ({ '--dock-width': `${dockSize}px` } as React.CSSProperties) : undefined}
        >
          <main className="main" id="main-content" tabIndex={-1} ref={mainRef}>
            <Suspense
              fallback={
                <div className="empty">
                  <Spinner />
                </div>
              }
            >
              <View key={uiLanguage} />
            </Suspense>
          </main>
          {dockOpen && <AgentDock onClose={toggleDock} onResize={(width) => setDrag({ base: savedDock, width })} />}
        </div>
      </AppLayout>
      {cloneOpen && <CloneRepo onClose={() => set({ cloneOpen: false })} />}
      {stopAgentsOpen && <StopAgents />}
      {labelsOpen && <LabelManager onClose={() => set({ labelsOpen: false })} />}
      {state.paletteOpen && <Palette />}
      <Tour />
      <CutTextHint />
      <Toasts />
      <InstallHost />
      <RemoveProjectHost />
      <HandOverNotice />
      <SessionWarningHost />
      <LanguageBanner />
      <AttentionAnnouncer />
      <SessionParkAlarms />
      <LeftSessionsAlarm />
    </>
  )
}
