/*
 * This service checks for application releases and manages downloaded updates.
 * Every system reads the GitHub Releases of the public repository skribly/agent with no token: macOS through its own
 * installer in mac-updater.ts, Windows and Linux through electron-updater with a fixed public GitHub feed. The update
 * channel of the settings (stable, or beta with prereleases) is read before every check, so switching it needs no
 * restart (src/shared/update-feed.ts). The portable build of Windows, which says so in PORTABLE_EXECUTABLE_FILE, only
 * learns about a new version: nothing is downloaded and no installer runs. A GitHub token saved by an earlier version for the former private feed is
 * deleted on start. A failed download reaches the person as the error event's state; the rejected download promise
 * electron-updater returns is caught here, so it is not left unhandled in the main process.
 */
import { app } from 'electron'
import updaterPkg from 'electron-updater'
import type { UpdateState } from '@shared/types'
import { emit } from '../bus'
import { hasSecret, setSecret } from '../store'
import { getSettings } from './settings'
import { LATEST_RELEASE, normalizeChannel, portableUpdate, PUBLIC_FEED, resolveFeed } from '@shared/update-feed'
import { download, fetchRelease, installOnQuit, newer } from './mac-updater'
import { networkBlocked } from './network'

const { autoUpdater } = updaterPkg
const FORMER_TOKEN = 'update-token'
let state: UpdateState = { status: 'idle' }

function set(next: UpdateState) {
  state = next
  emit('update:state', state)
}

const useMac = process.platform === 'darwin'
const portableFile = process.platform === 'win32' ? process.env.PORTABLE_EXECUTABLE_FILE : undefined
export const isPortable = (): boolean => !!portableFile
let macBundle: string | undefined
let macBusy = false

const switchedOff = (): UpdateState => ({ status: 'off', version: app.getVersion() })

function skipWhenOff(manual: boolean): boolean {
  if (!networkBlocked('updates')) return false
  if (manual && state.status !== 'ready') set(switchedOff())
  return true
}

async function macCheck(manual = false): Promise<void> {
  if (macBusy || skipWhenOff(manual)) return
  macBusy = true
  try {
    set({ status: 'checking' })
    const release = await fetchRelease(normalizeChannel(getSettings().updateChannel))
    if (!release || !newer(release.version, app.getVersion())) return set({ status: 'none', version: app.getVersion() })
    if (macBundle && state.version === release.version) return set({ status: 'ready', version: release.version })
    set({ status: 'downloading', version: release.version, progress: 0 })
    macBundle = await download(release, (progress) =>
      set({ status: 'downloading', version: release.version, progress })
    )
    set({ status: 'ready', version: release.version })
  } catch (error) {
    set({ status: 'error', message: (error as Error).message })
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

async function feedCheck(manual: boolean): Promise<void> {
  if (skipWhenOff(manual)) return
  configureFeed()
  const result = await autoUpdater
    .checkForUpdates()
    .catch((e) => void (manual ? set({ status: 'error', message: (e as Error).message }) : undefined))
  result?.downloadPromise?.catch(() => undefined)
}

export async function initUpdater(): Promise<void> {
  if (hasSecret(FORMER_TOKEN)) await setSecret(FORMER_TOKEN, undefined).catch(() => undefined)
  if (useMac) {
    app.on('will-quit', () => {
      if (macBundle && getSettings().autoUpdate) installOnQuit(macBundle, false)
    })
    if (app.isPackaged && getSettings().autoUpdate) {
      setTimeout(() => void macCheck(), 8000)
      setInterval(() => void macCheck(), 4 * 60 * 60_000)
    }
    return
  }
  configureFeed()
  autoUpdater.autoDownload = !portableFile
  autoUpdater.autoInstallOnAppQuit = !portableFile
  autoUpdater.on('checking-for-update', () => set({ status: 'checking' }))
  autoUpdater.on('update-available', (info) =>
    set(
      portableFile
        ? portableUpdate(portableFile, info.version)
        : { status: 'downloading', version: info.version, progress: 0 }
    )
  )
  autoUpdater.on('update-not-available', () => set({ status: 'none', version: app.getVersion() }))
  autoUpdater.on('download-progress', (p) => set({ ...state, status: 'downloading', progress: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (info) => set({ status: 'ready', version: info.version }))
  autoUpdater.on('error', (error) => {
    const unsigned = /code signature|not signed|ShipIt/i.test(error.message)
    set(
      unsigned
        ? {
            status: 'manual',
            version: state.version,
            releaseUrl: LATEST_RELEASE,
            message: 'Pobierz nową wersję ręcznie (aplikacja na macOS nie jest podpisana).'
          }
        : { status: 'error', message: error.message }
    )
  })
  if (app.isPackaged && getSettings().autoUpdate) {
    setTimeout(() => void feedCheck(false), 8000)
    setInterval(() => void feedCheck(false), 4 * 60 * 60_000)
  }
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
  if (useMac) await macCheck(true)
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
