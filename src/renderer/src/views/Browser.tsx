/*
 * This component provides an embedded browser with navigation, device views, and page tools.
 * The renderer uses it to inspect web pages alongside project work.
 *
 * Tabs with separate persistent profiles: the project preview and the agent sites (Claude, Codex, Cursor,
 * Gemini), so signing in to one does not mix with another and the session survives a restart of the app.
 * Electron expects the text attribute allowpopups="true", while the React types know it only as boolean.
 * Other views (for example Open Claude Design) ask for an address through the store, often before this view is
 * mounted. The request is a one-shot command from outside the view, so an effect turns it into tab state and clears
 * it; that is the one effect here allowed to set state, and the lint rule is switched off for that line only.
 * Text in the address field that is not an address goes to the search engine chosen in Settings.
 * A screenshot for an agent can be marked with a pen, arrows and boxes before it is saved to .skribly/shots.
 */

import {
  ArrowLeft,
  ArrowRight,
  Bug,
  Camera,
  Copy,
  CopyPlus,
  Laptop,
  Monitor,
  MousePointerClick,
  Plus,
  RotateCw,
  Search,
  Share2,
  ShieldCheck,
  Smartphone,
  Tablet,
  X
} from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { isFindKey } from '@shared/browser-find'
import { browserAddress } from '@shared/browser-search'
import { quoteMark, type PageMark } from '@shared/page-pick'
import { DEFAULT_PREFERENCES } from '@shared/preferences'
import { BrowserDevTools, ToolsDivider, useToolsDock } from '../components/BrowserDevTools'
import { BrowserFind } from '../components/BrowserFind'
import { ImageAnnotate } from '../components/ImageAnnotate'
import { Modal } from '../components/ui'
import { BrowserPick } from '../components/BrowserPick'
import { quoteInDock } from '../components/code/quote'
import { tr } from '../i18n/current'
import { Segmented } from '@skribly/ui/navigation'
import { keepGuestUnzoomed } from '../lib/accessibility'
import { formatShortcut } from '../lib/shortcuts'
import { duplicateTab } from '@shared/browser-tabs'
import { api, isDemo, isMac, on } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { webviewOf, type WebviewElement } from '../webview'
import { Button, IconButton } from '@skribly/ui/actions'
import { DropdownMenu, MenuItem, Tooltip } from '@skribly/ui/overlays'
import { Input } from '@skribly/ui/forms'

export type TabKind = 'preview' | 'claude' | 'codex' | 'cursor' | 'gemini'

interface Tab {
  id: string
  kind: TabKind
  url: string
  title: string
}

export const PROFILES: Record<
  TabKind,
  { label: string; home: string; partition: string; color: string; letter: string }
> = {
  preview: {
    label: 'Podgląd',
    home: 'http://localhost:5173',
    partition: 'persist:preview',
    color: '#64748B',
    letter: '▶'
  },
  claude: { label: 'Claude', home: 'https://claude.ai', partition: 'persist:claude', color: '#D97757', letter: 'C' },
  codex: {
    label: 'Codex',
    home: 'https://chatgpt.com/codex',
    partition: 'persist:codex',
    color: '#10A37F',
    letter: 'O'
  },
  cursor: {
    label: 'Cursor',
    home: 'https://cursor.com/agents',
    partition: 'persist:cursor',
    color: '#7C8CF8',
    letter: 'Cu'
  },
  gemini: {
    label: 'Gemini',
    home: 'https://gemini.google.com',
    partition: 'persist:gemini',
    color: '#4C8DF6',
    letter: 'G'
  }
}

export const kindOf = (url: string): TabKind => {
  const host = (() => {
    try {
      return new URL(url).hostname
    } catch {
      return ''
    }
  })()
  if (host.endsWith('claude.ai') || host.endsWith('claude.com')) return 'claude'
  if (host.endsWith('chatgpt.com') || host.endsWith('openai.com')) return 'codex'
  if (host.endsWith('cursor.com')) return 'cursor'
  if (host.endsWith('gemini.google.com')) return 'gemini'
  return 'preview'
}

const DEVICES = [
  { value: 'full', label: <Monitor />, width: '100%', name: 'Pełna szerokość' },
  { value: 'laptop', label: <Laptop />, width: '1366px', name: 'Laptop 1366' },
  { value: 'tablet', label: <Tablet />, width: '820px', name: 'Tablet 820' },
  { value: 'phone', label: <Smartphone />, width: '390px', name: 'Telefon 390' }
] as const
type Device = (typeof DEVICES)[number]['value']

const load = (): Tab[] => {
  try {
    const saved = JSON.parse(localStorage.getItem('skribly.browser.tabs') || '[]') as Tab[]
    if (Array.isArray(saved) && saved.length) return saved
  } catch {}
  return []
}

function TabView({
  tab,
  active,
  onNavigate
}: {
  tab: Tab
  active: boolean
  onNavigate: (patch: Partial<Tab>) => void
}) {
  const ref = useRef<WebviewElement>(null)
  const [initial] = useState(tab.url)
  const report = useRef(onNavigate)
  useEffect(() => {
    report.current = onNavigate
  })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const nav = (e: Event) => report.current({ url: (e as Event & { url: string }).url })
    const title = (e: Event) => report.current({ title: (e as Event & { title: string }).title })
    el.addEventListener('did-navigate', nav)
    el.addEventListener('did-navigate-in-page', nav)
    el.addEventListener('page-title-updated', title)
    const unzoom = () => keepGuestUnzoomed(el)
    el.addEventListener('dom-ready', unzoom)
    return () => {
      el.removeEventListener('dom-ready', unzoom)
      el.removeEventListener('did-navigate', nav)
      el.removeEventListener('did-navigate-in-page', nav)
      el.removeEventListener('page-title-updated', title)
    }
  }, [])
  return (
    <div style={{ display: active ? 'contents' : 'none' }}>
      <webview ref={ref} id={`wv-${tab.id}`} src={initial} partition={PROFILES[tab.kind].partition} {...POPUPS} />
    </div>
  )
}

const POPUPS = { allowpopups: 'true' } as object

export default function Browser() {
  const { projects, projectId, info, browserOpen, settings, set, toast } = useApp()
  const project = projects.find((p) => p.id === projectId)
  const [tabs, setTabs] = useState<Tab[]>(() => {
    const saved = load()
    return saved.length
      ? saved
      : [{ id: 't1', kind: 'preview', url: project?.config.devUrl || PROFILES.preview.home, title: 'Podgląd' }]
  })
  const [activeId, setActiveId] = useState(tabs[0].id)
  const [address, setAddress] = useState(() => (tabs.find((t) => t.id === activeId) || tabs[0])?.url || '')
  const [device, setDevice] = useState<Device>('full')
  const [share, setShare] = useState(false)
  const [pickTab, setPickTab] = useState('')
  const [picked, setPicked] = useState<{ mark: PageMark; src: string }>()
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const [shotSrc, setShotSrc] = useState<string | undefined>()
  const [findTab, setFindTab] = useState('')
  const findField = useRef<HTMLInputElement>(null)
  const [tools, setTools] = useState<string[]>([])
  const [dock, setDock] = useToolsDock()
  const view = useRef<HTMLDivElement>(null)
  const active = tabs.find((t) => t.id === activeId) || tabs[0]
  const activeUrl = active?.url

  const shownFor = `${active?.id}\n${activeUrl}`
  const [addressFor, setAddressFor] = useState(shownFor)
  if (addressFor !== shownFor) {
    setAddressFor(shownFor)
    setAddress(activeUrl || '')
  }

  useEffect(() => {
    try {
      localStorage.setItem('skribly.browser.tabs', JSON.stringify(tabs))
    } catch {}
  }, [tabs])
  useEffect(() => {
    if (activeUrl !== undefined) set({ browserUrl: activeUrl })
  }, [activeUrl, set])

  const updateTab = (id: string, patch: Partial<Tab>) =>
    setTabs((all) => all.map((t) => (t.id === id ? { ...t, ...patch } : t)))

  const open = (url: string, kind = kindOf(url)) => {
    const existing = tabs.find((t) => t.kind === kind && kind !== 'preview')
    if (existing) {
      setActiveId(existing.id)
      updateTab(existing.id, { url })
      void webviewOf(existing.id)
        ?.loadURL(url)
        .catch(() => undefined)
      return
    }
    const tab: Tab = { id: `t${Date.now().toString(36)}`, kind, url, title: PROFILES[kind].label }
    setTabs((all) => [...all, tab])
    setActiveId(tab.id)
  }

  const openRequested = useEffectEvent((url: string) => {
    open(url)
    set({ browserOpen: undefined })
  })
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    if (browserOpen) openRequested(browserOpen)
  }, [browserOpen])

  if (findTab && findTab !== active.id) setFindTab('')
  const openFind = () => {
    setFindTab(active.id)
    findField.current?.select()
  }
  const findKey = useEffectEvent(openFind)
  const findIn = useEffectEvent((contentsId: number) => {
    try {
      if (webviewOf(active.id)?.getWebContentsId() === contentsId) openFind()
    } catch {}
  })
  useEffect(() => {
    if (isDemo) return
    const onKey = (e: KeyboardEvent) => {
      const focused = document.activeElement
      if (!isFindKey(e, isMac) || (focused !== document.body && !view.current?.contains(focused))) return
      e.preventDefault()
      findKey()
    }
    document.addEventListener('keydown', onKey)
    const off = on('browser:find', ({ contentsId }) => findIn(contentsId))
    return () => {
      document.removeEventListener('keydown', onKey)
      off()
    }
  }, [])

  const addPreview = () => {
    const tab: Tab = {
      id: `t${Date.now().toString(36)}`,
      kind: 'preview',
      url: project?.config.devUrl || PROFILES.preview.home,
      title: 'Podgląd'
    }
    setTabs((all) => [...all, tab])
    setActiveId(tab.id)
  }
  const closeTools = (id: string) => setTools((all) => all.filter((tab) => tab !== id))
  const toggleTools = () => {
    if (isDemo) return
    if (tools.includes(active.id)) closeTools(active.id)
    else setTools([...tools, active.id])
  }
  const close = (id: string) => {
    closeTools(id)
    const rest = tabs.filter((t) => t.id !== id)
    if (!rest.length)
      rest.push({
        id: `t${Date.now().toString(36)}`,
        kind: 'preview',
        url: project?.config.devUrl || PROFILES.preview.home,
        title: 'Podgląd'
      })
    setTabs(rest)
    if (id === activeId) setActiveId(rest[rest.length - 1].id)
  }
  const duplicate = (id: string) => {
    const result = duplicateTab(tabs, id, `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`)
    if (!result.copy) return
    setTabs(result.tabs)
    setActiveId(result.copy.id)
  }
  const go = (raw: string) => {
    const url = browserAddress(raw, settings?.searchEngine ?? DEFAULT_PREFERENCES.searchEngine)
    const kind = kindOf(url)
    if (kind !== active.kind && kind !== 'preview') return open(url, kind)
    updateTab(active.id, { url })
    void webviewOf(active.id)
      ?.loadURL(url)
      .catch(() => undefined)
  }
  const wv = () => webviewOf(active?.id)

  const shot = () =>
    attempt(async () => {
      const el = wv()
      if (!el) throw new Error('Zrzut działa w aplikacji desktopowej.')
      const image = await el.capturePage()
      setShotSrc(image.toDataURL())
    })

  const saveShot = (dataUrl: string) =>
    void attempt(async () => {
      setShotSrc(undefined)
      const file = await api.shotSave(projectId, dataUrl)
      await navigator.clipboard.writeText(file).catch(() => undefined)
      return file
    }, 'Zrzut zapisany w .skribly/shots — ścieżka jest w schowku, wklej ją agentowi.')

  if (pickTab && pickTab !== active.id) setPickTab('')
  const startPick = () => {
    if (!projectId) return toast('info', 'Wybierz projekt, do którego rozmowy trafi element strony.')
    setPickTab(pickTab ? '' : active.id)
  }
  const attachPicked = (dataUrl: string) =>
    void attempt(async () => {
      if (!projectId || !picked) return
      quoteInDock(projectId, quoteMark(picked.mark, await api.shotSave(projectId, dataUrl)))
      setPicked(undefined)
      setPickTab('')
    })

  const width = (DEVICES.find((d) => d.value === device) ?? DEVICES[0]).width
  const port = info?.cdpEndpoint

  return (
    <div className="view flush" ref={view}>
      <div className="btabs" role="tablist">
        {tabs.map((t) => (
          <div
            key={t.id}
            role="tab"
            aria-selected={t.id === active.id}
            className={`btab ${t.id === active.id ? 'active' : ''}`}
            tabIndex={0}
            onClick={() => setActiveId(t.id)}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                setActiveId(t.id)
              }
            }}
            onAuxClick={(e) => e.button === 1 && close(t.id)}
            title={t.url}
          >
            <span className="fav" style={{ background: PROFILES[t.kind].color }}>
              {PROFILES[t.kind].letter}
            </span>
            <span className="ellipsis">{t.title || PROFILES[t.kind].label}</span>
            <button className="x" aria-label="Zamknij kartę" onClick={(e) => (e.stopPropagation(), close(t.id))}>
              <X size={12} />
            </button>
          </div>
        ))}
        <DropdownMenu
          placement="bottom start"
          trigger={
            <IconButton label="Nowa karta" size="sm" tooltipPlacement="bottom">
              <Plus />
            </IconButton>
          }
        >
          {(Object.keys(PROFILES) as TabKind[]).map((k) => (
            <MenuItem
              key={k}
              id={k}
              icon={
                <span
                  className="agent-avatar"
                  style={{ width: 20, height: 20, fontSize: 9, background: PROFILES[k].color }}
                >
                  {PROFILES[k].letter}
                </span>
              }
              description={
                k === 'preview'
                  ? project?.config.devUrl || 'localhost'
                  : `osobny profil · ${new URL(PROFILES[k].home).host}`
              }
              onAction={() => (k === 'preview' ? addPreview() : open(PROFILES[k].home, k))}
            >
              {k === 'preview' ? 'Podgląd projektu' : `Przeglądarka ${PROFILES[k].label}`}
            </MenuItem>
          ))}
        </DropdownMenu>
      </div>

      <div className="browser-bar" data-tour="browser-bar">
        <IconButton label="Wstecz" size="sm" onPress={() => wv()?.goBack()}>
          <ArrowLeft />
        </IconButton>
        <IconButton label="Dalej" size="sm" onPress={() => wv()?.goForward()}>
          <ArrowRight />
        </IconButton>
        <IconButton label="Odśwież" size="sm" onPress={() => wv()?.reload()}>
          <RotateCw />
        </IconButton>
        <Input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && go(address)}
          onFocus={(e) => e.target.select()}
          aria-label="Adres"
          spellCheck={false}
        />
        <Segmented<Device>
          label="Urządzenie"
          size="sm"
          value={device}
          onChange={setDevice}
          options={DEVICES.map((d) => ({ value: d.value, label: <span title={d.name}>{d.label}</span> }))}
        />
        <IconButton
          label="Narzędzia deweloperskie"
          size="sm"

          className={tools.includes(active.id) ? 'tb-active' : undefined}
          onPress={toggleTools}
        >
          <Bug />
        </IconButton>
        <IconButton label="Duplikuj kartę" size="sm" onPress={() => duplicate(active.id)}>
          <CopyPlus />
        </IconButton>
        {!isDemo && (
          <IconButton label={`Szukaj na tej stronie (${formatShortcut('mod+f')})`} size="sm" onPress={openFind}>
            <Search />
          </IconButton>
        )}
        <IconButton label="Zrzut ekranu dla agenta" size="sm" onPress={() => void shot()}>
          <Camera />
        </IconButton>
        {!isDemo && (
          <IconButton label="Wskaż element na stronie" size="sm" onPress={startPick}>
            <MousePointerClick />
          </IconButton>
        )}
        <IconButton
          label="Audyt WCAG / SEO tej strony"
          size="sm"

          onPress={() => set({ view: 'audits', browserUrl: active.url })}
        >
          <ShieldCheck />
        </IconButton>
        <Tooltip content="Udostępnij przeglądarkę agentom (Chrome DevTools Protocol)">
          <Button variant={port ? 'primary' : 'outline'} size="sm" onPress={() => setShare(true)}>
            <Share2 /> {port ? 'Agenci widzą' : 'Udostępnij'}
          </Button>
        </Tooltip>
      </div>

      {findTab === active.id && (
        <BrowserFind key={active.id} tabId={active.id} field={findField} onClose={() => setFindTab('')} />
      )}

      <div className={`browser-split ${dock.side}`}>
        <div className="browser-stage">
          <div className="browser-frame" ref={setFrame} style={{ width, maxWidth: '100%' }}>
            {isDemo ? (
              active.kind === 'preview' ? (
                <iframe
                  src={active.url}
                  title="Podgląd"
                  sandbox="allow-scripts allow-forms allow-popups allow-modals"
                />
              ) : (
                <div className="empty" style={{ height: '100%', background: 'var(--bg)' }}>
                  <h3>{PROFILES[active.kind].label} w osobnym profilu</h3>
                  <p>
                    W aplikacji desktopowej ta karta ładuje {new URL(PROFILES[active.kind].home).host} z własnymi
                    ciasteczkami — zalogujesz się raz i sesja zostaje.
                  </p>
                </div>
              )
            ) : (
              tabs.map((t) => (
                <TabView
                  key={t.id}
                  tab={t}
                  active={t.id === active.id}
                  onNavigate={(patch) => updateTab(t.id, patch)}
                />
              ))
            )}
          </div>
        </div>
        {tools.includes(active.id) && <ToolsDivider dock={dock} onChange={setDock} />}
        {tools.map((id) => (
          <BrowserDevTools
            key={id}
            tabId={id}
            shown={id === active.id}
            dock={dock}
            onDock={setDock}
            onClose={() => closeTools(id)}
          />
        ))}
      </div>

      {pickTab === active.id && frame && (
        <BrowserPick
          key={active.id}
          page={wv}
          frame={frame}
          onPick={(mark, src) => setPicked({ mark, src })}
          onClose={() => setPickTab('')}
        />
      )}
      {picked && (
        <ImageAnnotate
          title={tr('Oznacz i dołącz do rozmowy')}
          src={picked.src}
          onClose={() => setPicked(undefined)}
          onSave={attachPicked}
        />
      )}
      {share && (
        <Modal title="Przeglądarka dla agentów" onClose={() => setShare(false)}>
          {port ? (
            <>
              <p>
                Ta przeglądarka jest dostępna przez Chrome DevTools Protocol pod <code>{port}</code>. Agent z serwerem
                MCP przeglądarki widzi karty Skribly, klika, czyta konsolę i robi zrzuty — a Ty patrzysz na to samo.
              </p>
              {[
                [
                  'Claude Code',
                  `claude mcp add chrome-devtools -- npx chrome-devtools-mcp@latest --browserUrl ${port}`
                ],
                [
                  'Codex (~/.codex/config.toml)',
                  `[mcp_servers.chrome-devtools]\ncommand = "npx"\nargs = ["chrome-devtools-mcp@latest", "--browserUrl", "${port}"]`
                ],
                [
                  'Cursor (.cursor/mcp.json)',
                  JSON.stringify(
                    {
                      mcpServers: {
                        'chrome-devtools': {
                          command: 'npx',
                          args: ['chrome-devtools-mcp@latest', '--browserUrl', port]
                        }
                      }
                    },
                    null,
                    2
                  )
                ],
                ['Playwright MCP', `npx @playwright/mcp@latest --cdp-endpoint ${port}`]
              ].map(([label, text]) => (
                <div key={label} className="col" style={{ gap: 4 }}>
                  <div className="row">
                    <strong className="grow small">{label}</strong>
                    <Button
                      variant="ghost"
                      size="sm"
                      onPress={() =>
                        void navigator.clipboard
                          .writeText(text)
                          .then(() => useApp.getState().toast('ok', 'Skopiowano.'))
                      }
                    >
                      <Copy /> Kopiuj
                    </Button>
                  </div>
                  <div className="output-box">{text}</div>
                </div>
              ))}
              <p className="muted small">Serwery MCP włączysz i wyłączysz w widoku „Wtyczki i MCP”.</p>
            </>
          ) : (
            <>
              <p>
                Włącz udostępnianie w Ustawieniach → Przeglądarka dla agentów. Po restarcie Skribly otworzy port
                DevTools tylko na 127.0.0.1, a tu pojawią się gotowe konfiguracje dla Claude Code, Codexa i Cursora.
              </p>
              <Button onPress={() => (setShare(false), set({ view: 'settings' }))}>Przejdź do ustawień</Button>
            </>
          )}
        </Modal>
      )}
      {shotSrc && (
        <ImageAnnotate
          title={tr('Oznacz zrzut')}
          src={shotSrc}
          onClose={() => setShotSrc(undefined)}
          onSave={saveShot}
        />
      )}
    </div>
  )
}
