/*
 * Where Skribly Agent reads its updates: the GitHub Releases of its own public repository skribly/agent, with no
 * token. resolveFeed gives, for a system and a channel, the electron-updater feed (Windows and Linux) or the URLs
 * the macOS updater fetches. The stable channel reads only full releases (`releases/latest`); the beta channel,
 * switched on in Settings → Updates, also reads prereleases: electron-updater through allowPrerelease, macOS through
 * the releases Atom feed, whose newest tag gives the download folder of latest-mac.yml and the zip. Every release,
 * a prerelease too, carries latest.yml, latest-mac.yml and latest-linux.yml (electron-builder.yml sets
 * detectUpdateChannel: false). compareVersions orders versions as semver does, so 1.1.0-beta.2 comes before 1.1.0.
 * The portable build of Windows cannot be updated by the installer of the feed, which would put a second copy on the
 * computer: portableUpdate says what the person does instead. A copy kept by Scoop is replaced by Scoop, which knows
 * full releases only; for any other copy, and for a prerelease, the page of the release holds the new file.
 * failedUpdate is the state after an error: without a known new version the check failed, with one only its download did.
 */
import type { UpdateState } from './types'

export const RELEASE_OWNER = 'skribly'
export const RELEASE_REPO = 'agent'
export const RELEASE_HOME = `${RELEASE_OWNER}/${RELEASE_REPO}`
export const RELEASES_PAGE = `https://github.com/${RELEASE_HOME}/releases`
export const LATEST_RELEASE = `${RELEASES_PAGE}/latest`

export type UpdateChannel = 'stable' | 'beta'
export const normalizeChannel = (value: unknown): UpdateChannel => (value === 'beta' ? 'beta' : 'stable')

export const PUBLIC_FEED = {
  provider: 'github',
  owner: RELEASE_OWNER,
  repo: RELEASE_REPO,
  releaseType: 'release'
} as const

export type FeedPlan =
  | { system: 'feed'; channel: UpdateChannel; options: typeof PUBLIC_FEED; allowPrerelease: boolean }
  | { system: 'mac'; channel: UpdateChannel; latestMac?: string; releasesAtom?: string }

export const downloadBase = (tag?: string): string =>
  tag ? `${RELEASES_PAGE}/download/${encodeURIComponent(tag)}` : `${LATEST_RELEASE}/download`

export function resolveFeed(platform: string, channel: UpdateChannel): FeedPlan {
  if (platform !== 'darwin')
    return { system: 'feed', channel, options: { ...PUBLIC_FEED }, allowPrerelease: channel === 'beta' }
  return channel === 'beta'
    ? { system: 'mac', channel, releasesAtom: `${RELEASES_PAGE}.atom` }
    : { system: 'mac', channel, latestMac: `${downloadBase()}/latest-mac.yml` }
}

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

export function compareVersions(a: string, b: string): number {
  const pa = VERSION.exec(a.trim())
  const pb = VERSION.exec(b.trim())
  if (!pa || !pb) return 0
  for (let i = 1; i <= 3; i++) if (Number(pa[i]) !== Number(pb[i])) return Number(pa[i]) - Number(pb[i])
  if (!pa[4] || !pb[4]) return (pa[4] ? -1 : 0) + (pb[4] ? 1 : 0)
  const xa = pa[4].split('.')
  const xb = pb[4].split('.')
  for (let i = 0; i < Math.max(xa.length, xb.length); i++) {
    if (xa[i] === undefined) return -1
    if (xb[i] === undefined) return 1
    const na = /^\d+$/.test(xa[i])
    const nb = /^\d+$/.test(xb[i])
    if (na && nb && Number(xa[i]) !== Number(xb[i])) return Number(xa[i]) - Number(xb[i])
    if (na !== nb) return na ? -1 : 1
    if (!na && xa[i] !== xb[i]) return xa[i] < xb[i] ? -1 : 1
  }
  return 0
}

export const newer = (a: string, b: string): boolean => compareVersions(a, b) > 0

export function newestTag(atom: string): string | undefined {
  const tags = [...atom.matchAll(/\/releases\/tag\/([^"'<>\s]+)/g)]
    .map((m) => {
      try {
        return decodeURIComponent(m[1])
      } catch {
        return ''
      }
    })
    .filter((tag) => VERSION.test(tag) && tag.startsWith('v'))
  return tags.reduce<string | undefined>((best, tag) => (!best || newer(tag, best) ? tag : best), undefined)
}

export const SCOOP_UPDATE = 'scoop update skribly-agent'
const SCOOP_FOLDER = /[\\/]apps[\\/]skribly-agent[\\/]/i

export function portableUpdate(file: string, version: string): UpdateState {
  const releaseUrl = `${RELEASES_PAGE}/tag/v${encodeURIComponent(version)}`
  const byScoop = SCOOP_FOLDER.test(file) && !version.includes('-')
  return byScoop
    ? {
        status: 'manual',
        version,
        releaseUrl,
        command: SCOOP_UPDATE,
        message: 'Tę kopię aktualizuje Scoop. Zamknij aplikację i wpisz w PowerShellu to polecenie:'
      }
    : {
        status: 'manual',
        version,
        releaseUrl,
        message: 'Wersja przenośna nie podmienia się sama. Pobierz nowy plik Skribly-Portable i zastąp nim obecny.'
      }
}

export function failedUpdate(reason: string, version: string | undefined): UpdateState {
  return version
    ? {
        status: 'manual',
        version,
        releaseUrl: `${RELEASES_PAGE}/tag/v${encodeURIComponent(version)}`,
        message: `Nowa wersja nie pobrała się sama (${reason}). Pobierz ją z GitHuba i zainstaluj.`
      }
    : { status: 'error', message: reason }
}
