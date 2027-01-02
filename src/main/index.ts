/*
 * Creates and manages the Electron application shell and its main window lifecycle.
 * It initializes menus, themes, tray behavior, and the main process services used by Skribly.
 * The Chrome DevTools Protocol port that lets agents drive the browser pane is set before the app is ready. The
 * browser webview may not open windows or take over the app; identity-provider logins of the agent tabs stay in the app
 * with the tab's profile and every other https: link opens in the system browser. The window is sandboxed, and its
 * navigation, popup, webview, permission and Content-Security-Policy rules live in window-security.ts, applied to
 * every session as it is created. The window opens at once while the login shell's environment is read beside it
 * (startup.ts); panes from before a restart are restored with the full PATH before the interface's requests are
 * answered, and the control API, the Docker watcher and the updater start only after that.
 * The tray, its menu and a second start bring the window forward through window-show.ts, which replaces a window that
 * was closed (and so destroyed) instead of touching it; under the end-to-end switch of window-show.ts the first window
 * shows without taking the focus. measure.ts is the second import and does nothing unless the app
 * is started with --measure (scripts/measure.mjs). The tray icon follows Settings (tray.show), and on Windows and Linux
 * closing the last window quits unless the person keeps the app in the tray (tray.closeToTray). A session can have a
 * window of its own (session-windows.ts); those windows load the same page and close with the main one.
 * Two start flags leave before the single-instance lock, any Chromium switch or any window: `--skribly-cli <args>` runs
 * the `skribly` command headless (cli-mode.ts) and `--self-test-secrets` checks the password store and exits
 * (services/selftest.ts). Everything else, the app itself, starts in startApp. A development build started through the
 * fork path (fork-build.ts) does not take over the `skribly:` links of the installed app, and quitting stops the
 * development builds this app started.
 */
import { usesLegacyProfile } from './profile'
import { measuring } from './services/measure'
import { app, BrowserWindow, Menu, nativeTheme, screen, session, shell, Tray, nativeImage } from 'electron'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Settings } from '@shared/types'
import { keepsRunning, type TrayPrefs } from '@shared/preferences'
import { watchFindKey } from './browser-keys'
import { emit } from './bus'
import { endChildren, isQuitting } from './children'
import { loadShellEnv } from './env'
import { LEGACY_PROTOCOL } from './legacy'
import { isForkBuild } from './fork-build'
import { fork } from './plugin-host/fork'
import { registerIpc } from './ipc'
import { startup } from './startup'
import { startKeepAwake } from './services/keep-awake'
import { initDesignDownloads } from './services/integrations'
import { setConfirmWindow, startControl, stopControl } from './services/control'
import { stopRemoteView } from './services/remote-view'
import { announceAttention, onAttention, pruneAttention } from './services/attention'
import { pruneParks } from './services/session-park'
import { holdSavedSessions, killAll, listTerminals, restoreSessions } from './services/pty'
import { killAllAcpPanes } from './services/acp/panes'
import { appMenuTemplate, textMenuTemplate } from './menus'
import { trayMenuTemplate, type TrayMenuState } from './tray-menu'
import { getSettings, onSettingsChange, setSettings } from './services/settings'
import { applySystemCertificates } from './services/system-certs'
import { initUiLanguage, mt, onUiLanguageChange, uiLanguageChanged } from './services/ui-language'
import { initUpdater, updateCheck } from './services/updater'
import { watchTray } from './services/tray-state'
import { watchTurns } from './services/turn-snapshots'
import { watchSessions } from './services/session-watch'
import { watchAutoCompact } from './services/auto-compact'
import { pruneActivities, watchSessionSettle } from './services/session-settle'
import { startHarness, stopHarness } from './services/harness'
import { watchAgentClis } from './services/cli-auto-update'
import { recoverPipelineRuns } from './services/pipelines'
import { secureAppSession, secureMainWindow, secureSession } from './window-security'
import { startDockerWatcher, stopDockerWatcher } from './services/docker'
import { startAppScheduler, stopAppScheduler } from './services/app-schedule'
import { startTrackerWatcher, stopTrackerWatcher } from './services/tracker-watch'
import { startTrackerSessionReporter } from './services/tracker-session-reporter'
import { startPrWatcher, stopPrWatcher } from './services/pr-watch'
import { showOrCreate, showsQuietly } from './window-show'
import { loadWindowState, MIN_HEIGHT, MIN_WIDTH, saveWindowState, usableBounds } from './window-state'
import { cliArgs, runCli } from './cli-mode'
import { runSecretsSelfTest, selfTestingSecrets } from './services/selftest'
import { showSecretsWarning } from './services/secrets-warning'
import { onSecretsWarning, readJson } from './store'
import { registerPluginScheme } from './plugin-host/runtime'
import { plugins } from './plugin-host/app'
import { closeSessionWindows, setSessionWindowHost } from './session-windows'
import { setPluginPageHost } from './plugin-host/page-view'
import { linkFromArgv } from '@shared/deep-link'
import { receiveDeepLink } from './services/deep-link'

void usesLegacyProfile
void measuring

const here = path.dirname(fileURLToPath(import.meta.url))
const appUrl = process.env.ELECTRON_RENDERER_URL || pathToFileURL(path.join(here, '../renderer/index.html')).href
const resources = app.isPackaged ? process.resourcesPath : path.join(here, '../../resources')

let win: BrowserWindow | undefined
let tray: Tray | undefined

function appWindow(size: Electron.BrowserWindowConstructorOptions, hash?: string): BrowserWindow {
  const created = new BrowserWindow({
    ...size,
    show: false,
    title: 'Skribly Agent',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#111318' : '#FFFDF8',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    titleBarOverlay:
      process.platform === 'darwin'
        ? false
        : { color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#ECEDF0' : '#14171D', height: 38 },
    trafficLightPosition: { x: 14, y: 12 },
    icon: path.join(resources, 'tray.png'),
    webPreferences: {
      preload: path.join(here, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: true,
      spellcheck: false
    }
  })
  created.once('ready-to-show', () => (showsQuietly() ? created.showInactive() : created.show()))
  secureMainWindow(created.webContents, appUrl, (url) => shell.openExternal(url))
  created.webContents.on('context-menu', (_event, text) => {
    const items = textMenuTemplate(mt, text)
    if (items.length) Menu.buildFromTemplate(items).popup({ window: created })
  })
  created.webContents.on('did-attach-webview', (_event, guest) =>
    watchFindKey(guest, (contentsId) => emit('browser:find', { contentsId }))
  )
  if (process.env.ELECTRON_RENDERER_URL)
    void created.loadURL(process.env.ELECTRON_RENDERER_URL + (hash ? `#${hash}` : ''))
  else void created.loadFile(path.join(here, '../renderer/index.html'), hash ? { hash } : undefined)
  return created
}

const createSessionWindow = (id: string): BrowserWindow =>
  appWindow({ width: 960, height: 720, minWidth: 480, minHeight: 320 }, `session=${encodeURIComponent(id)}`)

function createWindow(): BrowserWindow {
  const created = appWindow({
    ...usableBounds(
      loadWindowState(),
      screen.getAllDisplays().map((d) => d.workArea)
    ),
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT
  })
  win = created
  if (loadWindowState().maximized) created.maximize()
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  const remember = (): void => {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      if (created.isDestroyed() || created.isMinimized()) return
      saveWindowState({
        ...(created.isMaximized() ? loadWindowState() : created.getBounds()),
        maximized: created.isMaximized()
      })
    }, 400)
  }
  created.on('resize', remember)
  created.on('move', remember)
  created.on('maximize', remember)
  created.on('unmaximize', remember)
  created.on('closed', () => {
    if (win === created) win = undefined
    closeSessionWindows()
  })
  return created
}

function createTray(): void {
  const icon = nativeImage
    .createFromPath(path.join(resources, process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png'))
    .resize({ width: 18, height: 18 })
  if (process.platform === 'darwin') icon.setTemplateImage(true)
  tray = new Tray(icon)
  tray.setToolTip('Skribly Agent')
  tray.on('click', showWindow)
}

function syncTray(prefs: TrayPrefs): void {
  if (prefs.show && !tray) {
    createTray()
    refreshTray()
    showBadge(waiting)
  } else if (!prefs.show && tray) {
    tray.destroy()
    tray = undefined
  }
}

let waiting = 0

function showBadge(count: number): void {
  waiting = count
  app.setBadgeCount(count)
  if (process.platform === 'darwin') tray?.setTitle(count ? String(count) : '')
  tray?.setToolTip(count ? `Skribly Agent · ${mt('Czeka na Ciebie')}: ${count}` : 'Skribly Agent')
}

function showWindow(): void {
  showOrCreate(win, createWindow)
}

let trayState: TrayMenuState | undefined

const saved = (patch: Partial<Settings>): void => emit('settings:changed', setSettings(patch))

function refreshTray(state: TrayMenuState | undefined = trayState): void {
  trayState = state
  if (!state) return
  tray?.setContextMenu(
    Menu.buildFromTemplate(
      trayMenuTemplate(mt, state, {
        show: showWindow,
        openInboxItem: (id) => {
          showWindow()
          emit('notify:click', { terminalId: id })
        },
        openProject: (projectId) => {
          showWindow()
          emit('tray:open', { projectId })
        },
        setQuietNotifications: (on) => saved({ quiet: { ...getSettings().quiet, sound: !on } }),
        setNetworkOff: (networkOff) => saved({ networkOff }),
        openSettings: () => {
          showWindow()
          emit('tray:open', { view: 'settings' })
        },
        checkUpdates: () => {
          showWindow()
          void updateCheck()
        }
      })
    )
  )
}

function chooseLanguage(language: string): void {
  const next = setSettings({ language })
  uiLanguageChanged()
  emit('settings:changed', next)
}

function refreshAppMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      appMenuTemplate(mt, { platform: process.platform, language: getSettings().language, choose: chooseLanguage })
    )
  )
}

function startApp(): void {
  const settings = getSettings()
  if (settings.shareBrowserWithAgents) {
    app.commandLine.appendSwitch('remote-debugging-port', String(settings.cdpPort))
    app.commandLine.appendSwitch('remote-allow-origins', `http://127.0.0.1:${settings.cdpPort}`)
  }

  if (!app.requestSingleInstanceLock()) app.quit()
  registerPluginScheme()

  app.on('session-created', (created) => secureSession(created, appUrl))

  if (!isForkBuild() && !process.windowsStore) {
    app.setAsDefaultProtocolClient('skribly')
    app.setAsDefaultProtocolClient(LEGACY_PROTOCOL)
  }

  app.on('second-instance', (_event, argv) => {
    receiveDeepLink(linkFromArgv(argv))
    if (app.isReady()) showWindow()
  })

  app.on('open-url', (event, url) => {
    event.preventDefault()
    receiveDeepLink(url)
    if (app.isReady()) showWindow()
  })

  void (async () => {
    await app.whenReady()
    secureAppSession(session.defaultSession, appUrl)
    app.setAppUserModelId('pl.dawidolko.skribly.agent')
    await startup({
      shellEnv: loadShellEnv,
      openWindow: (ready) => {
        holdSavedSessions()
        registerIpc(appUrl, ready)
        startKeepAwake()
        initDesignDownloads()
        initUiLanguage()
        onSecretsWarning(showSecretsWarning)
        createWindow()
        receiveDeepLink(linkFromArgv(process.argv))
        setConfirmWindow(() => (!win || win.isDestroyed() ? createWindow() : win))
        setSessionWindowHost(createSessionWindow)
        setPluginPageHost(() => (!win || win.isDestroyed() ? undefined : win))
        refreshAppMenu()
        onUiLanguageChange(() => {
          refreshAppMenu()
          showBadge(waiting)
        })
        nativeTheme.on('updated', () => emit('theme:system', { dark: nativeTheme.shouldUseDarkColors }))
        app.on('activate', () => {
          if (BrowserWindow.getAllWindows().length === 0) createWindow()
        })
      },
      withPath: async () => {
        await restoreSessions().catch(() => 0)
        pruneAttention(listTerminals().map((t) => t.id))
        const sessions = [...listTerminals(), ...readJson<Array<{ id: string }>>('chats', [])].map((s) => s.id)
        pruneParks(sessions)
        pruneActivities(sessions)
      },
      services: () => {
        applySystemCertificates(getSettings().systemCertificates !== false)
        onSettingsChange((s) => applySystemCertificates(s.systemCertificates !== false))
        void startControl().catch(() => undefined)
        syncTray(getSettings().tray)
        onSettingsChange((s) => syncTray(s.tray))
        watchTray(refreshTray, true)
        watchTurns()
        watchSessions()
        watchAutoCompact()
        watchSessionSettle()
        startHarness()
        watchAgentClis()
        recoverPipelineRuns()
        onAttention((snapshot) => showBadge(snapshot.count))
        announceAttention()
        startDockerWatcher()
        startTrackerWatcher()
        startTrackerSessionReporter()
        startPrWatcher()
        startAppScheduler()
        void initUpdater()
      },
      quitting: isQuitting
    })
  })()

  app.on('window-all-closed', () => {
    if (!keepsRunning(process.platform, getSettings().tray)) app.quit()
  })

  app.on('before-quit', () => {
    stopHarness()
    endChildren()
    void plugins.stopAll()
    void fork.stopAll()
    killAll()
    killAllAcpPanes()
    stopControl()
    stopRemoteView()
    stopDockerWatcher()
    stopTrackerWatcher()
    stopPrWatcher()
    stopAppScheduler()
  })
}

const cli = cliArgs()
if (cli) runCli(cli)
else if (selfTestingSecrets()) runSecretsSelfTest()
else startApp()
