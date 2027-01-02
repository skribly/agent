/*
 * This service checks for application releases and manages downloaded updates.
 * Every system reads the GitHub Releases of the public repository skribly/agent with no token: macOS through its own
 * installer in mac-updater.ts, Windows and Linux through electron-updater with a fixed public GitHub feed. The update
 * channel of the settings (stable, or beta with prereleases) is read before every check, so switching it needs no
 * restart (src/shared/update-feed.ts). The portable build of Windows, which says so in PORTABLE_EXECUTABLE_FILE, only
 * learns about a new version: nothing is downloaded and no installer runs. A GitHub token saved by an earlier version for the former private feed is
 * deleted on start. Nothing fails in silence: a check that failed is the state error, a new version that could not be
 * downloaded is the state manual with the page of its release, and a version that is already downloaded stays ready
 * when a later check fails. The rejected download promise electron-updater returns is caught here, so it is not left
 * unhandled in the main process. A window asks for the state when it opens (updateState), because a window opened from
 * the tray has heard no earlier event. Besides the check at the start and every four hours, an app that comes back to
 * the front checks again when the last check is older than half an hour. The Microsoft Store package
 * (process.windowsStore) never asks the feed: its folder is read-only and the Store updates it.
 */
import { app } from 'electron'
import updaterPkg from 'electron-updater'
import type { UpdateState } from '@shared/types'
import { emit } from '../bus'
import { hasSecret, setSecret } from '../store'
import { getSettings } from './settings'
import { failedUpdate, normalizeChannel, portableUpdate, PUBLIC_FEED, resolveFeed } from '@shared/update-feed'
import { download, fetchRelease, installOnQuit, newer } from './mac-updater'
import { networkBlocked } from './network'

const { autoUpdater } = updaterPkg
const FORMER_TOKEN = 'update-token'
const FRESH_MS = 30 * 60_000
let state: UpdateState = { status: 'idle' }
let found: string | undefined
let ready: string | undefined
let checkedAt = 0

function set(next: UpdateState) {
  state = next
  emit('update:state', state)
}

export const updateState = (): UpdateState => state

const fail = (error: unknown): void =>
  set(
    ready
      ? { status: 'ready', version: ready }
      : failedUpdate(error instanceof Error ? error.message : String(error), found)
  )

const useMac = process.platform === 'darwin'
const portableFile = process.platform === 'win32' ? process.env.PORTABLE_EXECUTABLE_FILE : undefined
export const isPortable = (): boolean => !!portableFile
let macBundle: string | undefined
let macBusy = false

const byStore = (): UpdateState => ({
  status: 'none',
  version: app.getVersion(),
  message: 'Tę kopię aktualizuje Microsoft Store.'
})

const switchedOff = (): UpdateState => ({ status: 'off', version: app.getVersion() })

function skipWhenOff(manual: boolean): boolean {
  if (!networkBlocked('updates')) return false
  if (manual && state.status !== 'ready') set(switchedOff())
  return true
}

async function macCheck(manual = false): Promise<void> {
  if (macBusy || skipWhenOff(manual)) return
  macBusy = true
  checkedAt = Date.now()
  found = undefined
  try {
    set({ status: 'checking' })
    const release = await fetchRelease(normalizeChannel(getSettings().updateChannel))
    if (!release || !newer(release.version, app.getVersion())) return set({ status: 'none', version: app.getVersion() })
    if (macBundle && ready === release.version) return set({ status: 'ready', version: release.version })
    found = release.version
    ready = undefined
    macBundle = undefined
    set({ status: 'downloading', version: release.version, progress: 0 })
    macBundle = await download(release, (progress) =>
      set({ status: 'downloading', version: release.version, progress })
    )
    ready = release.version
    set({ status: 'ready', version: release.version })
  } catch (error) {
    fail(error)
  } finally {
    macBusy = false
  }
}

export function configureFeed(): void {
  const plan = resolveFeed(process.platform, normalizeChannel(getSettings().updateChannel))
  if (plan.system !== 'feed') return
  autoUpdater.allowPrerelease = plan.allowPrerelease
  autoUpdater.setFeedURL({ ...plan.options })
}

async function feedCheck(manual = false): Promise<void> {
  if (state.status === 'downloading' || skipWhenOff(manual)) return
  checkedAt = Date.now()
  found = undefined
  configureFeed()
  const result = await autoUpdater.checkForUpdates().catch(fail)
  result?.downloadPromise?.catch(() => undefined)
}

function checkByItself(check: () => Promise<void>): void {
  if (!app.isPackaged || !getSettings().autoUpdate) return
  setTimeout(() => void check(), 8000)
  setInterval(() => void check(), 4 * 60 * 60_000)
  app.on('browser-window-focus', () => {
    if (checkedAt && Date.now() - checkedAt > FRESH_MS) void check()
  })
}

export async function initUpdater(): Promise<void> {
  if (hasSecret(FORMER_TOKEN)) await setSecret(FORMER_TOKEN, undefined).catch(() => undefined)
  if (process.windowsStore) return set(byStore())
  if (useMac) {
    app.on('will-quit', () => {
      if (macBundle && getSettings().autoUpdate) installOnQuit(macBundle, false)
    })
    return checkByItself(macCheck)
  }
  configureFeed()
  autoUpdater.autoDownload = !portableFile
  autoUpdater.autoInstallOnAppQuit = !portableFile
  autoUpdater.on('checking-for-update', () => set({ status: 'checking' }))
  autoUpdater.on('update-available', (info) => {
    found = info.version
    if (ready !== info.version) ready = undefined
    set(
      portableFile
        ? portableUpdate(portableFile, info.version)
        : { status: 'downloading', version: info.version, progress: 0 }
    )
  })
  autoUpdater.on('update-not-available', () => set({ status: 'none', version: app.getVersion() }))
  autoUpdater.on('download-progress', (p) => set({ ...state, status: 'downloading', progress: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (info) => {
    ready = info.version
    set({ status: 'ready', version: info.version })
  })
  autoUpdater.on('error', fail)
  checkByItself(feedCheck)
}

export { PUBLIC_FEED }

export async function updateCheck(): Promise<UpdateState> {
  if (!app.isPackaged) {
    set({
      status: 'none',
      version: app.getVersion(),
      message: 'Wersja deweloperska — aktualizacje działają w zbudowanej aplikacji.'
    })
    return state
  }
  if (process.windowsStore) set(byStore())
  else if (useMac) await macCheck(true)
  else await feedCheck(true)
  return state
}

export function updateInstall(): void {
  if (state.status !== 'ready') return
  if (useMac && macBundle) {
    installOnQuit(macBundle, true)
    macBundle = undefined
    app.quit()
  } else autoUpdater.quitAndInstall()
}
