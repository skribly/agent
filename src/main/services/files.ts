/*
 * Provides project file browsing and file content operations for the renderer.
 * It builds file trees, reads and writes project files, and derives language information from Git helpers.
 * Project file paths are resolved so that anything leaving the project folder (../, absolute paths) is rejected, and so
 * is a path whose real location leaves it through a symbolic link (a link to another folder, a dangling link); a link
 * that stays inside the project and a name that only starts with two dots are fine. The interface polls the
 * modification time and size of the open file to reload it after the agent changed it.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { FileNode } from '@shared/types'
import { git, isRepo, languageOf } from './git'
import { filePreviewKind, imageMime, PREVIEW_LIMIT_BYTES } from '@shared/file-preview'

const SKIP = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  '.next',
  '.nuxt',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  '.idea',
  '.cache'
])
const MAX_FILES = 20_000
const MAX_READ = 2 * 1024 * 1024

const outside = (): never => {
  throw new Error('Ścieżka poza katalogiem projektu.')
}

const within = (real: string, root: string): boolean =>
  real === root || real.startsWith(root.endsWith(path.sep) ? root : root + path.sep)

const exists = (p: string): boolean => {
  try {
    fs.lstatSync(p)
    return true
  } catch {
    return false
  }
}

function realOf(full: string): string {
  const rest: string[] = []
  let at = full
  while (!exists(at)) {
    const up = path.dirname(at)
    if (up === at) break
    rest.unshift(path.basename(at))
    at = up
  }
  try {
    return path.join(fs.realpathSync(at), ...rest)
  } catch {
    return outside()
  }
}

export function inside(root: string, rel: string): string {
  if (typeof rel !== 'string') throw new Error('Niepoprawna ścieżka pliku.')
  const full = path.resolve(root, rel)
  const relative = path.relative(root, full)
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) outside()
  if (!exists(root)) return full
  if (!within(realOf(full), fs.realpathSync(root))) outside()
  return full
}

async function listPaths(root: string): Promise<string[]> {
  if (await isRepo(root)) {
    const out = await git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
    return out.split('\0').filter(Boolean).slice(0, MAX_FILES)
  }
  const result: string[] = []
  const walk = (dir: string, rel: string) => {
    if (result.length >= MAX_FILES) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.has(entry.name)) continue
      const childRel = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(path.join(dir, entry.name), childRel)
      else result.push(childRel)
    }
  }
  walk(root, '')
  return result
}

export async function tree(root: string): Promise<FileNode[]> {
  const paths = await listPaths(root)
  const top: FileNode[] = []
  const dirs = new Map<string, FileNode>()
  for (const file of paths.toSorted()) {
    const parts = file.split('/')
    let level = top
    let acc = ''
    for (let i = 0; i < parts.length; i++) {
      acc = acc ? `${acc}/${parts[i]}` : parts[i]
      const last = i === parts.length - 1
      if (last) level.push({ name: parts[i], path: acc, dir: false })
      else {
        let node = dirs.get(acc)
        if (!node) {
          node = { name: parts[i], path: acc, dir: true, children: [] }
          dirs.set(acc, node)
          level.push(node)
        }
        level = node.children ?? []
      }
    }
  }
  const sort = (nodes: FileNode[]) => {
    nodes.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1))
    for (const n of nodes) if (n.children) sort(n.children)
  }
  sort(top)
  return top
}

export function read(root: string, rel: string): { content: string; language: string; tooLarge?: boolean } {
  const full = inside(root, rel)
  const info = fs.statSync(full)
  if (info.size > MAX_READ) return { content: '', language: 'plaintext', tooLarge: true }
  const buffer = fs.readFileSync(full)
  if (buffer.subarray(0, 8000).includes(0)) return { content: '', language: 'plaintext', tooLarge: true }
  return { content: buffer.toString('utf8'), language: languageOf(rel) }
}

export function write(root: string, rel: string, content: string): void {
  if (typeof content !== 'string') throw new Error('Niepoprawna zawartość pliku.')
  if (typeof rel === 'string' && !rel.trim()) throw new Error('Niepoprawna ścieżka pliku.')
  const full = inside(root, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
}

export function stat(root: string, rel: string): { mtimeMs: number; size: number } | null {
  try {
    const st = fs.statSync(inside(root, rel))
    return st.isFile() ? { mtimeMs: st.mtimeMs, size: st.size } : null
  } catch {
    return null
  }
}

export function preview(root: string, rel: string): { url: string } | { tooLarge: true } | null {
  const mime = imageMime(rel)
  if (!mime) return null
  const full = inside(root, rel)
  const info = fs.statSync(full)
  if (!info.isFile()) return null
  if (info.size > PREVIEW_LIMIT_BYTES) return { tooLarge: true }
  return { url: `data:${mime};base64,${fs.readFileSync(full).toString('base64')}` }
}

const notPdf = (): Error => new Error('Ten plik nie jest dokumentem PDF.')

export function checkedPdf(file: string): string {
  const full = fs.realpathSync(file)
  if (filePreviewKind(full) !== 'pdf' || !fs.statSync(full).isFile()) throw notPdf()
  const head = Buffer.alloc(1024)
  const fd = fs.openSync(full, 'r')
  try {
    fs.readSync(fd, head, 0, head.length, 0)
  } finally {
    fs.closeSync(fd)
  }
  if (!head.includes('%PDF-')) throw notPdf()
  return full
}

export const pdfToOpen = (root: string, rel: string): string => checkedPdf(inside(root, rel))

export function copyOut(root: string, rel: string, target: string): void {
  const full = inside(root, rel)
  if (!fs.statSync(full).isFile()) throw new Error('To nie jest plik.')
  fs.copyFileSync(full, target)
}
