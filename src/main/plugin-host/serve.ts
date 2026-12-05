/*
 * What the `skribly-plugin://<name>/` scheme answers (.docs/adr/0003-plugin-code-in-a-sandboxed-renderer.md). It
 * serves only the files of that one plugin's folder, read through the containment helper (no symbolic link, nothing
 * outside, at most 8 MB), with a type from the file's extension and a Content-Security-Policy that allows the plugin's
 * own scripts and styles and nothing from anywhere else, no request and no frame; an HTML page (a view or a settings
 * section) also gets the policy's `sandbox allow-scripts`, so it has no dialogs, popups, forms or downloads, as in a
 * sandboxed frame. serveEnabled asks on every request whether the plugin is still enabled and unchanged (the
 * service's dataOf) and answers 404 when it is not, so the session of a disabled or changed plugin serves nothing.
 * isOwnPage says whether an address is a page of that one plugin (never the reserved paths), the rule
 * of every navigation in a plugin's page view, and pageBounds turns the rectangle the renderer reports in CSS pixels
 * into whole window pixels for that view, or nothing when it has no area. Two reserved paths under
 * `/__skribly/` are the app's own: the host page and its script, which run the plugin in the hidden window. Another
 * plugin's name, a path with `..`, a hidden file, a file in a writable data path (data, never code) or a missing one
 * get a 404 with no body. The data check runs twice, because macOS and Windows open `Data/x.js`, `DATA/x.js`, another
 * Unicode form or (on Windows) `data./x.js` as the same file as `data/x.js`: first on the folded spelling of the request
 * (underPath), then, after the containment helper has read the file, on its real path on disk against the real paths
 * of the data folders, so no spelling or link reaches a data file. No Electron import, so the answers are tested on
 * temporary folders.
 */
import fs from 'node:fs'
import path from 'node:path'
import { insidePlugin, isPluginName, underPath } from '@shared/plugin-api'
import { readInside } from '../services/contained'

export const PLUGIN_SCHEME = 'skribly-plugin'
export const HOST_PAGE = '__skribly/host.html'
export const HOST_SCRIPT = '__skribly/host.js'
export const SERVE_LIMIT = 8 * 1024 * 1024

export const PLUGIN_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'"
].join('; ')

export const PLUGIN_PAGE_CSP = `${PLUGIN_CSP}; sandbox allow-scripts`

const TYPES: Record<string, string> = {
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  woff2: 'font/woff2',
  txt: 'text/plain; charset=utf-8'
}

export interface Served {
  status: number
  headers: Record<string, string>
  body: Buffer | string
}

const NOT_FOUND: Served = { status: 404, headers: { 'Content-Type': 'text/plain' }, body: '' }

const answer = (body: Buffer | string, type: string, policy = PLUGIN_CSP): Served => ({
  status: 200,
  headers: {
    'Content-Type': type,
    'Content-Security-Policy': policy,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  },
  body
})

export const pluginUrl = (name: string, file: string): string => `${PLUGIN_SCHEME}://${name}/${file}`

export const hostPageHtml = (): string =>
  `<!doctype html><html><head><meta charset="utf-8"><title>plugin</title><script src="/${HOST_SCRIPT}"></script></head><body></body></html>`

export interface ServeOptions {
  name: string
  base: string
  data: string[]
  hostScript: () => string | undefined
}

export function servePlugin(url: string, options: ServeOptions): Served {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return NOT_FOUND
  }
  if (parsed.protocol !== `${PLUGIN_SCHEME}:` || parsed.hostname !== options.name || !isPluginName(options.name))
    return NOT_FOUND
  let file: string
  try {
    file = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''))
  } catch {
    return NOT_FOUND
  }
  if (file === HOST_PAGE) return answer(hostPageHtml(), TYPES.html)
  if (file === HOST_SCRIPT) {
    const script = options.hostScript()
    return script === undefined ? NOT_FOUND : answer(script, TYPES.js)
  }
  if (!insidePlugin(file) || file.split('/').some((part) => part.startsWith('.') || part === '__skribly'))
    return NOT_FOUND
  if (options.data.some((data) => underPath(file, data))) return NOT_FOUND
  const type = TYPES[file.split('.').pop()?.toLowerCase() ?? '']
  if (!type) return NOT_FOUND
  let data: Buffer | undefined
  try {
    data = readInside(options.base, [options.name, ...file.split('/')], SERVE_LIMIT)
  } catch {
    return NOT_FOUND
  }
  if (data === undefined) return NOT_FOUND
  if (realInsideData(path.join(options.base, options.name), file, options.data)) return NOT_FOUND
  return answer(data, type, type === TYPES.html ? PLUGIN_PAGE_CSP : PLUGIN_CSP)
}

export function serveEnabled(
  url: string,
  options: Omit<ServeOptions, 'data'> & { dataOf: (name: string) => string[] | undefined }
): Served {
  const data = options.dataOf(options.name)
  if (!data) return NOT_FOUND
  return servePlugin(url, { name: options.name, base: options.base, data, hostScript: options.hostScript })
}

export function isOwnPage(url: string, name: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== `${PLUGIN_SCHEME}:` || parsed.hostname !== name || !isPluginName(name)) return false
  return !parsed.pathname.split('/').some((part) => part === '__skribly' || part.startsWith('.'))
}

export interface PageRect {
  x: number
  y: number
  width: number
  height: number
}

export function pageBounds(rect: PageRect | null | undefined, zoom: number): PageRect | undefined {
  if (
    !rect ||
    ![rect.x, rect.y, rect.width, rect.height, zoom].every((n) => typeof n === 'number' && Number.isFinite(n))
  )
    return undefined
  const scale = zoom > 0 ? zoom : 1
  const x = Math.max(0, Math.round(rect.x * scale))
  const y = Math.max(0, Math.round(rect.y * scale))
  const width = Math.round((rect.x + rect.width) * scale) - x
  const height = Math.round((rect.y + rect.height) * scale) - y
  return width >= 1 && height >= 1 ? { x, y, width, height } : undefined
}

const realOf = (target: string): string | undefined => {
  try {
    return fs.realpathSync.native(target)
  } catch {
    return undefined
  }
}

const folded = (real: string): string => real.normalize('NFC').toLowerCase()

export function realInsideData(folder: string, file: string, data: string[]): boolean {
  const real = realOf(path.join(folder, ...file.split('/')))
  if (real === undefined) return true
  return data.some((entry) => {
    const root = realOf(path.join(folder, ...entry.split('/')))
    if (root === undefined) return false
    const [a, b] = [folded(real), folded(root)]
    return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep)
  })
}
