/*
 * This service discovers editor themes from installed extensions and Open VSX.
 * It reads theme data and exposes normalized theme information to the application.
 * A theme downloaded from Open VSX is unpacked file by file under the app's themes folder; an entry whose path has a
 * `.` or `..` part, split on `/` or `\`, is skipped, so a crafted archive cannot write outside that folder on Windows,
 * where `\` is a separator too.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parse as parseJsonc } from 'jsonc-parser'
import { unzipSync } from 'fflate'
import type { InstalledExtension, MarketExtension, ThemeData, ThemeInfo, ThemeSource } from '@shared/types'
import { BUILTIN_THEMES, themeToVars } from '@shared/themes'
import { dataDir } from '../store'
import { run, which } from '../env'
import { guard, netFetch } from './network'

type Editor = 'vscode' | 'cursor' | 'windsurf' | 'vscodium'

const home = os.homedir()
const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')

const USER_DIRS: Record<Editor, string[]> = {
  vscode: [path.join(home, '.vscode', 'extensions'), path.join(home, '.vscode-insiders', 'extensions')],
  cursor: [path.join(home, '.cursor', 'extensions')],
  windsurf: [path.join(home, '.windsurf', 'extensions')],
  vscodium: [path.join(home, '.vscode-oss', 'extensions')]
}

const APP_DIRS: Record<Editor, string[]> = {
  vscode: [
    '/Applications/Visual Studio Code.app/Contents/Resources/app/extensions',
    path.join(localAppData, 'Programs', 'Microsoft VS Code', 'resources', 'app', 'extensions'),
    '/usr/share/code/resources/app/extensions',
    '/snap/code/current/usr/share/code/resources/app/extensions'
  ],
  cursor: [
    '/Applications/Cursor.app/Contents/Resources/app/extensions',
    path.join(localAppData, 'Programs', 'cursor', 'resources', 'app', 'extensions'),
    '/opt/Cursor/resources/app/extensions'
  ],
  windsurf: [
    '/Applications/Windsurf.app/Contents/Resources/app/extensions',
    path.join(localAppData, 'Programs', 'Windsurf', 'resources', 'app', 'extensions')
  ],
  vscodium: [
    '/Applications/VSCodium.app/Contents/Resources/app/extensions',
    '/usr/share/codium/resources/app/extensions'
  ]
}

const downloadedDir = () => path.join(dataDir(), 'themes')

interface Entry {
  info: ThemeInfo
  file: string
}

let index: Map<string, Entry> | undefined

interface ThemeContribution {
  id?: string
  label?: string
  path?: string
  uiTheme?: string
}

interface ExtensionManifest {
  publisher?: string
  name: string
  displayName: string
  version: string
  contributes?: { themes?: ThemeContribution[] }
}

interface ThemeFile {
  include?: string
  colors?: Record<string, string>
  tokenColors?: ThemeData['tokenColors']
  type?: string
  name?: string
}

interface MarketRaw {
  namespace: string
  name: string
  displayName?: string
  description?: string
  version: string
  downloadCount?: number
  files?: { icon?: string; download?: string }
  categories?: string[]
}

function readJsonc<T>(file: string): T {
  return parseJsonc(fs.readFileSync(file, 'utf8'), [], { allowTrailingComma: true, disallowComments: false }) as T
}

const nls = (value: string, dir: string): string => {
  const m = /^%(.+)%$/.exec(value || '')
  if (!m) return value
  try {
    return readJsonc<Record<string, string>>(path.join(dir, 'package.nls.json'))[m[1]] || m[1]
  } catch {
    return m[1]
  }
}

function themesOfExtension(dir: string, source: ThemeSource, add: (e: Entry) => void): number {
  let pkg: ExtensionManifest | undefined
  try {
    pkg = readJsonc<ExtensionManifest>(path.join(dir, 'package.json'))
  } catch {
    return 0
  }
  const manifest = pkg
  const themes = manifest?.contributes?.themes || []
  themes.forEach((t, i) => {
    const file = path.join(dir, t.path || '')
    if (!t.path || !fs.existsSync(file) || !/\.json$/i.test(file)) return
    const type: ThemeInfo['type'] = /hc/.test(t.uiTheme || '') ? 'hc' : t.uiTheme === 'vs' ? 'light' : 'dark'
    const extension = `${manifest?.publisher || 'vscode'}.${manifest?.name}`
    add({
      file,
      info: {
        id: `${source}:${extension}:${t.id || t.label || i}`,
        label: nls(t.label || t.id || manifest?.displayName || '', dir),
        source,
        type,
        extension,
        file
      }
    })
  })
  return themes.length
}

function buildIndex(): Map<string, Entry> {
  const map = new Map<string, Entry>()
  const add = (e: Entry) => {
    if (!map.has(e.info.id)) map.set(e.info.id, e)
  }
  for (const editor of Object.keys(USER_DIRS) as Editor[]) {
    for (const root of [...USER_DIRS[editor], ...APP_DIRS[editor]]) {
      if (!fs.existsSync(root)) continue
      for (const name of fs.readdirSync(root)) {
        if (name.startsWith('.')) continue
        themesOfExtension(path.join(root, name), editor, add)
      }
    }
  }
  if (fs.existsSync(downloadedDir())) {
    for (const name of fs.readdirSync(downloadedDir()))
      themesOfExtension(path.join(downloadedDir(), name, 'extension'), 'downloaded', add)
  }
  return map
}

function loadFile(
  file: string,
  depth = 0
): { colors: Record<string, string>; tokenColors: ThemeData['tokenColors']; type?: string; name?: string } {
  const json = readJsonc<ThemeFile | null>(file) || {}
  let base = { colors: {} as Record<string, string>, tokenColors: [] as ThemeData['tokenColors'] }
  if (json.include && depth < 5) base = loadFile(path.resolve(path.dirname(file), json.include), depth + 1)
  const tokenColors = Array.isArray(json.tokenColors) ? json.tokenColors : []
  return {
    colors: { ...base.colors, ...json.colors },
    tokenColors: [...base.tokenColors, ...tokenColors],
    type: json.type,
    name: json.name
  }
}

export function themesList(): ThemeInfo[] {
  index = buildIndex()
  const builtin: ThemeInfo[] = BUILTIN_THEMES.map((t) => {
    const v = themeToVars(t)
    return {
      id: t.id,
      label: t.label,
      source: 'builtin',
      type: t.type,
      preview: { bg: v['--bg'], fg: v['--fg'], accent: v['--accent'], side: v['--side'] }
    }
  })
  const rest = [...index.values()].map(({ info, file }) => {
    try {
      const data = loadFile(file)
      const v = themeToVars({ id: info.id, label: info.label, type: info.type, colors: data.colors, tokenColors: [] })
      return Object.assign({}, info, {
        preview: { bg: v['--bg'], fg: v['--fg'], accent: v['--accent'], side: v['--side'] }
      })
    } catch {
      return info
    }
  })
  return [...builtin, ...rest.toSorted((a, b) => a.label.localeCompare(b.label))]
}

export function themeLoad(id: string): ThemeData {
  const builtin = BUILTIN_THEMES.find((t) => t.id === id)
  if (builtin) return builtin
  index ??= buildIndex()
  const entry = index.get(id)
  if (!entry) return BUILTIN_THEMES[1]
  const data = loadFile(entry.file)
  return { id, label: entry.info.label, type: entry.info.type, colors: data.colors, tokenColors: data.tokenColors }
}

export async function marketSearch(query: string, category = 'Themes'): Promise<MarketExtension[]> {
  const url = new URL('https://open-vsx.org/api/-/search')
  url.searchParams.set('query', query)
  if (category) url.searchParams.set('category', category)
  url.searchParams.set('size', '36')
  url.searchParams.set('sortBy', query ? 'relevance' : 'downloadCount')
  url.searchParams.set('sortOrder', 'desc')
  const response = await netFetch('theme-market', url, { signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`Open VSX: HTTP ${response.status}`)
  const data = (await response.json()) as { extensions: MarketRaw[] }
  return (data.extensions || []).map((e) => ({
    id: `${e.namespace}.${e.name}`,
    namespace: e.namespace,
    name: e.name,
    displayName: e.displayName || e.name,
    description: e.description || '',
    version: e.version,
    downloads: e.downloadCount || 0,
    icon: e.files?.icon,
    categories: e.categories || [],
    download: e.files?.download as string
  }))
}

export async function marketInstallTheme(ext: MarketExtension): Promise<ThemeInfo[]> {
  if (!ext || typeof ext.download !== 'string' || typeof ext.id !== 'string')
    throw new Error('Pobieranie tylko z open-vsx.org.')
  if (!ext.download.startsWith('https://open-vsx.org/')) throw new Error('Pobieranie tylko z open-vsx.org.')
  const response = await netFetch('theme-market', ext.download, { signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error(`Pobieranie nie powiodło się: HTTP ${response.status}`)
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()), {
    filter: (f) => f.name.startsWith('extension/') && /\.(json|md)$/i.test(f.name) && f.originalSize < 5 * 1024 * 1024
  })
  const target = path.join(downloadedDir(), ext.id.replace(/[^\w.-]/g, '_'))
  fs.rmSync(target, { recursive: true, force: true })
  for (const [name, content] of Object.entries(files)) {
    const parts = name.split(/[\\/]/)
    if (parts.some((part) => part === '..' || part === '.' || part === '')) continue
    const dest = path.resolve(target, ...parts)
    if (!dest.startsWith(target + path.sep)) continue
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, content)
  }
  index = undefined
  return themesList().filter((t) => t.source === 'downloaded' && t.extension && t.id.includes(ext.name))
}

export function extensionsInstalled(): InstalledExtension[] {
  const out: InstalledExtension[] = []
  for (const editor of Object.keys(USER_DIRS) as Editor[]) {
    for (const root of USER_DIRS[editor]) {
      if (!fs.existsSync(root)) continue
      for (const name of fs.readdirSync(root)) {
        try {
          const pkg = readJsonc<ExtensionManifest>(path.join(root, name, 'package.json'))
          out.push({
            id: `${pkg.publisher}.${pkg.name}`,
            name: nls(pkg.displayName || pkg.name, path.join(root, name)),
            version: pkg.version,
            editor,
            themes: (pkg.contributes?.themes || []).length
          })
        } catch {}
      }
    }
  }
  return out.toSorted((a, b) => a.name.localeCompare(b.name))
}

const EDITOR_CLI: Record<'vscode' | 'cursor' | 'windsurf', { command: string; bundled: string[] }> = {
  vscode: {
    command: 'code',
    bundled: [
      '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
      path.join(localAppData, 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd')
    ]
  },
  cursor: {
    command: 'cursor',
    bundled: [
      '/Applications/Cursor.app/Contents/Resources/app/bin/cursor',
      path.join(localAppData, 'Programs', 'cursor', 'resources', 'app', 'bin', 'cursor.cmd')
    ]
  },
  windsurf: { command: 'windsurf', bundled: ['/Applications/Windsurf.app/Contents/Resources/app/bin/windsurf'] }
}

export function editorCli(editor: 'vscode' | 'cursor' | 'windsurf'): string | undefined {
  const spec = EDITOR_CLI[editor]
  return which(spec.command) || spec.bundled.find((f) => fs.existsSync(f))
}

export async function extensionInstallInEditor(id: string, editor: 'vscode' | 'cursor' | 'windsurf'): Promise<string> {
  if (!/^[\w-]+\.[\w.-]+$/.test(id)) throw new Error('Nieprawidłowy identyfikator rozszerzenia.')
  const cli = editorCli(editor)
  if (!cli) throw new Error(`Nie znaleziono polecenia edytora (${EDITOR_CLI[editor].command}).`)
  guard('editor-extension')
  const r = await run(cli, ['--install-extension', id], { timeout: 120_000 })
  if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim())
  return r.stdout.trim().split('\n').pop() || 'Zainstalowano.'
}
