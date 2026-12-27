/*
 * This service searches project files with ripgrep or a Node based fallback.
 * It parses matches and returns previews for the renderer search interface.
 * Searches project files with ripgrep (from PATH or the VS Code or Cursor bundle) and, without it, a simple Node walk that
 * skips dependency and build folders. The path is passed explicitly because ripgrep with a pipe on stdin would read stdin
 * instead of the folder. Long (e.g. minified) lines are cut to a window around the hit. ripgrep reports UTF-8 byte offsets
 * while the editor counts characters, so they are converted to columns (1 = first char). Exit code 1 means no hits and 2
 * with results is usually single unreadable files. Globs are comma separated, commas inside {a,b} stay; a glob without "/"
 * matches a file name at any depth, with "/" the whole path. The Node fallback reads text files up to 1 MB, no binaries,
 * and also takes over when a regex uses syntax that differs between ripgrep and JS (e.g. lookbehind).
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { SearchMatch, SearchOptions } from '@shared/types'
import { startChild } from '../children'
import { which } from '../env'
import { git, isRepo } from './git'
import { untilSequential } from '../sequential'

const SKIP = [
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  '.cache'
]
const DEFAULT_MAX = 2000
const MAX_FILE = 1024 * 1024
const MAX_FILES = 30_000
const PREVIEW = 240

let rgPath: string | null | undefined

export function findRg(): string | undefined {
  if (rgPath !== undefined) return rgPath || undefined
  const candidates: string[] = []
  const fromPath = which('rg')
  if (fromPath) candidates.push(fromPath)
  if (process.platform === 'darwin') {
    for (const appDir of [
      '/Applications/Visual Studio Code.app',
      '/Applications/Cursor.app',
      '/Applications/Windsurf.app',
      '/Applications/VSCodium.app'
    ]) {
      const base = `${appDir}/Contents/Resources/app`
      candidates.push(
        `${base}/node_modules/@vscode/ripgrep/bin/rg`,
        `${base}/node_modules.asar.unpacked/@vscode/ripgrep/bin/rg`,
        `${base}/node_modules.asar.unpacked/@vscode/ripgrep-universal/bin/darwin-${process.arch}/rg`
      )
    }
  } else if (process.platform === 'linux') {
    for (const base of [
      '/usr/share/code/resources/app',
      '/opt/visual-studio-code/resources/app',
      '/usr/share/cursor/resources/app'
    ]) {
      candidates.push(
        `${base}/node_modules/@vscode/ripgrep/bin/rg`,
        `${base}/node_modules.asar.unpacked/@vscode/ripgrep/bin/rg`
      )
    }
  }
  rgPath =
    candidates.find((c) => {
      try {
        return fs.statSync(c).isFile()
      } catch {
        return false
      }
    }) || null
  return rgPath || undefined
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function preview(line: string, start: number, len: number): { text: string; at: number } {
  const clean = line.replace(/\r?\n$/, '')
  if (clean.length <= PREVIEW) return { text: clean, at: start }
  const from = Math.max(0, start - 60)
  const to = Math.min(clean.length, Math.max(from + PREVIEW, start + len + 20))
  const prefix = from > 0 ? '…' : ''
  return { text: prefix + clean.slice(from, to) + (to < clean.length ? '…' : ''), at: start - from + prefix.length }
}

type RgText = { text?: string; bytes?: string }
const rgText = (v: RgText | undefined): string =>
  v?.text !== undefined ? v.text : v?.bytes ? Buffer.from(v.bytes, 'base64').toString('utf8') : ''

export function parseRgLine(line: string): SearchMatch[] {
  if (!line.startsWith('{')) return []
  let msg: {
    type?: string
    data?: { path?: RgText; lines?: RgText; line_number?: number; submatches?: Array<{ start: number; end: number }> }
  }
  try {
    msg = JSON.parse(line)
  } catch {
    return []
  }
  if (msg.type !== 'match' || !msg.data) return []
  const file = rgText(msg.data.path).replace(/\\/g, '/').replace(/^\.\//, '')
  const raw = msg.data.lines?.bytes
    ? Buffer.from(msg.data.lines.bytes, 'base64')
    : Buffer.from(msg.data.lines?.text || '', 'utf8')
  const text = raw.toString('utf8')
  const out: SearchMatch[] = []
  for (const sm of msg.data.submatches || []) {
    const start = raw.subarray(0, sm.start).toString('utf8').length
    const len = raw.subarray(sm.start, sm.end).toString('utf8').length
    const p = preview(text, start, len)
    out.push({ file, line: msg.data.line_number || 1, col: start + 1, len, text: p.text, at: p.at })
  }
  return out
}

function rgArgs(query: string, opts: SearchOptions): string[] {
  const args = ['--json', '--no-config', '--hidden', '--max-filesize', '2M']
  if (!opts.caseSensitive) args.push('--ignore-case')
  if (!opts.regex) args.push('--fixed-strings')
  for (const dir of SKIP) args.push('-g', `!${dir}`)
  for (const glob of splitGlobs(opts.glob)) args.push('-g', glob)
  args.push('-e', query, '--', '.')
  return args
}

export function splitGlobs(glob?: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const c of glob || '') {
    if (c === '{') depth++
    else if (c === '}') depth = Math.max(0, depth - 1)
    if (c === ',' && !depth) {
      out.push(cur)
      cur = ''
    } else cur += c
  }
  out.push(cur)
  return out.map((g) => g.trim()).filter(Boolean)
}

function searchRg(rg: string, root: string, query: string, opts: SearchOptions, max: number): Promise<SearchMatch[]> {
  return new Promise((resolve, reject) => {
    const child = startChild(() =>
      spawn(rg, rgArgs(query, opts), { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    )
    const results: SearchMatch[] = []
    let rest = ''
    let stderr = ''
    let done = false
    const finish = (error?: Error) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (error) reject(error)
      else resolve(results)
    }
    const timer = setTimeout(() => (child.kill(), finish()), 20_000)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (done) return
      const lines = (rest + chunk).split('\n')
      rest = lines.pop() || ''
      for (const l of lines) {
        for (const m of parseRgLine(l)) {
          results.push(m)
          if (results.length >= max) {
            child.kill()
            return finish()
          }
        }
      }
    })
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (e) => finish(e))
    child.on('close', (code) => {
      if (rest) for (const m of parseRgLine(rest)) if (results.length < max) results.push(m)
      if (code === 2 && !results.length && stderr.trim()) return finish(new Error(stderr.trim().split('\n')[0]))
      finish()
    })
  })
}

export function globToRegExp(glob: string): RegExp {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*') {
      if (glob[i + 1] === '*') {
        re += '.*'
        i++
        if (glob[i + 1] === '/') i++
      } else re += '[^/]*'
    } else if (c === '?') re += '[^/]'
    else if (c === '{') {
      const end = glob.indexOf('}', i)
      if (end < 0) re += '\\{'
      else {
        re +=
          '(?:' +
          glob
            .slice(i + 1, end)
            .split(',')
            .map(escapeRe)
            .join('|') +
          ')'
        i = end
      }
    } else re += escapeRe(c)
  }
  return new RegExp(`^${re}$`)
}

const hit = (g: { re: RegExp; base: boolean }, file: string) => {
  if (!g.base)
    return g.re.test(file) || file.split('/').some((_, i, parts) => g.re.test(parts.slice(0, i + 1).join('/')))
  return file.split('/').some((part) => g.re.test(part))
}

export function globFilter(glob?: string): (file: string) => boolean {
  const list = splitGlobs(glob).map((g) => {
    const neg = g.startsWith('!')
    const body = (neg ? g.slice(1) : g).replace(/^\.?\//, '').replace(/\/$/, '')
    return { neg, re: globToRegExp(body), base: !body.includes('/') }
  })
  const include = list.filter((g) => !g.neg)
  const exclude = list.filter((g) => g.neg)
  return (file) => (!include.length || include.some((g) => hit(g, file))) && !exclude.some((g) => hit(g, file))
}

async function listFiles(root: string): Promise<string[]> {
  if (await isRepo(root)) {
    const out = await git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z']).catch(() => '')
    return out
      .split('\0')
      .filter((f) => f && !f.split('/').some((p) => SKIP.includes(p)))
      .slice(0, MAX_FILES)
  }
  const result: string[] = []
  const walk = async (dir: string, rel: string) => {
    if (result.length >= MAX_FILES) return
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    await untilSequential(entries, async (e) => {
      if (SKIP.includes(e.name)) return false
      const childRel = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) await walk(path.join(dir, e.name), childRel)
      else if (e.isFile()) result.push(childRel)
      return result.length >= MAX_FILES
    })
  }
  await walk(root, '')
  return result
}

export async function searchNode(
  root: string,
  query: string,
  opts: SearchOptions,
  max: number
): Promise<SearchMatch[]> {
  const re = new RegExp(opts.regex ? query : escapeRe(query), opts.caseSensitive ? 'g' : 'gi')
  const filter = globFilter(opts.glob)
  const files = (await listFiles(root)).filter(filter)
  const results: SearchMatch[] = []
  const started = Date.now()
  await untilSequential(files, async (file) => {
    if (results.length >= max || Date.now() - started > 20_000) return true
    const full = path.join(root, file)
    let buffer: Buffer
    try {
      const st = await fs.promises.stat(full)
      if (!st.isFile() || st.size > MAX_FILE) return false
      buffer = await fs.promises.readFile(full)
    } catch {
      return false
    }
    if (buffer.subarray(0, 8000).includes(0)) return false
    const lines = buffer.toString('utf8').split('\n')
    for (let i = 0; i < lines.length && results.length < max; i++) {
      const line = lines[i]
      re.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = re.exec(line)) && results.length < max) {
        if (!m[0].length) {
          re.lastIndex++
          continue
        }
        const p = preview(line, m.index, m[0].length)
        results.push({ file, line: i + 1, col: m.index + 1, len: m[0].length, text: p.text, at: p.at })
      }
    }
    return false
  })
  return results
}

export async function searchText(root: string, query: string, opts: SearchOptions = {}): Promise<SearchMatch[]> {
  if (!query || typeof query !== 'string') return []
  const wanted = typeof opts.max === 'number' && Number.isFinite(opts.max) && opts.max !== 0 ? opts.max : DEFAULT_MAX
  const max = Math.max(1, Math.min(wanted, 20_000))
  if (opts.regex) {
    try {
      RegExp(query)
    } catch (error) {
      throw new Error(`Niepoprawne wyrażenie regularne: ${(error as Error).message}`, { cause: error })
    }
  }
  const rg = findRg()
  if (rg) {
    try {
      return await searchRg(rg, root, query, opts, max)
    } catch (error) {
      if (!opts.regex) throw error
    }
  }
  return searchNode(root, query, opts, max)
}
