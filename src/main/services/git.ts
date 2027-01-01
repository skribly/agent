/*
 * Provides Git repository inspection and command helpers for project services.
 * It reads status, history, diffs, branches, and repository metadata used by the application.
 * A snapshot of the working folder is a tree written through a temporary copy of the index (git add -A, write-tree):
 * ignored files stay out and the folder, the real index and the stash are not touched.
 * excludeLocally adds a pattern to `.git/info/exclude` without following a symbolic link: a linked `info` folder or a
 * linked `exclude` file is left alone, so a repository that ships one never makes the app append outside `.git`.
 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  addedFile,
  parseUnifiedDiff,
  REVIEW_LIMITS,
  withFingerprint,
  type ReviewFile,
  type ReviewScope
} from '@shared/review'
import type { GitCommit, GitFile, GitStatus } from '@shared/types'
import { run } from '../env'
import { guard } from './network'
import { stripTrailers } from './commit'

export async function git(cwd: string, args: string[], input?: string): Promise<string> {
  const result = await run('git', ['-c', 'core.quotepath=off', ...args], { cwd, input, timeout: 60_000 })
  if (result.code !== 0) throw new Error((result.stderr || result.stdout).trim() || `git ${args[0]} nie powiódł się`)
  return result.stdout
}

export async function isRepo(cwd: string): Promise<boolean> {
  return (await run('git', ['rev-parse', '--is-inside-work-tree'], { cwd })).stdout.trim() === 'true'
}

const kindOf = (x: string, y: string): GitFile['kind'] => {
  if (x === 'U' || y === 'U' || (x === 'A' && y === 'A') || (x === 'D' && y === 'D')) return 'conflict'
  const c = x !== '.' && x !== ' ' ? x : y
  if (c === 'A') return 'added'
  if (c === 'D') return 'deleted'
  if (c === 'R' || c === 'C') return 'renamed'
  return 'modified'
}

export async function status(cwd: string): Promise<GitStatus> {
  if (!(await isRepo(cwd))) return { isRepo: false, branch: '', ahead: 0, behind: 0, files: [] }
  const out = await git(cwd, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'])
  const result: GitStatus = { isRepo: true, branch: '', ahead: 0, behind: 0, files: [] }
  const parts = out.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const line = parts[i]
    if (!line) continue
    if (line.startsWith('# branch.head ')) result.branch = line.slice(14)
    else if (line.startsWith('# branch.upstream ')) result.upstream = line.slice(18)
    else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(line)
      if (m) {
        result.ahead = Number(m[1])
        result.behind = Number(m[2])
      }
    } else if (line.startsWith('1 ') || line.startsWith('2 ') || line.startsWith('u ')) {
      const fields = line.split(' ')
      const xy = fields[1]
      const file = line.startsWith('1 ')
        ? fields.slice(8).join(' ')
        : line.startsWith('2 ')
          ? fields.slice(9).join(' ')
          : fields.slice(10).join(' ')
      if (line.startsWith('2 ')) i++
      const [x, y] = [xy[0], xy[1]]
      const kind = line.startsWith('u ') ? 'conflict' : kindOf(x, y)
      if (kind === 'conflict') {
        result.files.push({ path: file, index: x, worktree: y, staged: false, kind })
        continue
      }
      if (x !== '.') result.files.push({ path: file, index: x, worktree: y, staged: true, kind: kindOf(x, '.') })
      if (y !== '.') result.files.push({ path: file, index: x, worktree: y, staged: false, kind: kindOf('.', y) })
    } else if (line.startsWith('? ')) {
      result.files.push({ path: line.slice(2), index: '?', worktree: '?', staged: false, kind: 'untracked' })
    }
  }
  return result
}

const LANGS: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  md: 'markdown',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'html',
  vue: 'html',
  svelte: 'html',
  py: 'python',
  php: 'php',
  java: 'java',
  kt: 'kotlin',
  cs: 'csharp',
  go: 'go',
  rs: 'rust',
  rb: 'ruby',
  sql: 'sql',
  yml: 'yaml',
  yaml: 'yaml',
  xml: 'xml',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  hpp: 'cpp',
  swift: 'swift',
  dart: 'dart',
  tex: 'latex',
  toml: 'ini',
  ini: 'ini',
  dockerfile: 'dockerfile'
}

export const languageOf = (file: string): string => {
  const base = path.basename(file).toLowerCase()
  if (base === 'dockerfile') return 'dockerfile'
  const ext = base.split('.').pop() || ''
  return (Object.hasOwn(LANGS, ext) ? LANGS[ext] : undefined) || 'plaintext'
}

const show = async (cwd: string, spec: string): Promise<string> => {
  const r = await run('git', ['show', spec], { cwd })
  return r.code === 0 ? r.stdout : ''
}

export async function diff(cwd: string, file: string, staged: boolean) {
  if (typeof file !== 'string') throw new Error('Niepoprawna ścieżka pliku.')
  const original = staged
    ? await show(cwd, `HEAD:${file}`)
    : (await show(cwd, `:${file}`)) || (await show(cwd, `HEAD:${file}`))
  let modified = ''
  if (staged) modified = await show(cwd, `:${file}`)
  else {
    try {
      modified = fs.readFileSync(path.join(cwd, file), 'utf8')
    } catch {
      modified = ''
    }
  }
  const binary = original.includes('\0') || modified.includes('\0')
  const deleted = !binary && modified === '' && original !== '' && !(await exists(cwd, file, staged))
  return {
    original,
    modified,
    language: languageOf(file),
    ...(binary ? { binary } : {}),
    ...(deleted ? { deleted } : {})
  }
}

const exists = async (cwd: string, file: string, staged: boolean): Promise<boolean> =>
  staged ? (await run('git', ['cat-file', '-e', `:${file}`], { cwd })).code === 0 : fs.existsSync(path.join(cwd, file))

export async function stage(cwd: string, files: string[], add: boolean): Promise<void> {
  if (!Array.isArray(files) || files.some((f) => typeof f !== 'string')) throw new Error('Niepoprawna lista plików.')
  if (!files.length) return
  if (add) await git(cwd, ['add', '--', ...files])
  else await git(cwd, ['restore', '--staged', '--', ...files]).catch(() => git(cwd, ['rm', '--cached', '--', ...files]))
}

export async function discard(cwd: string, files: string[]): Promise<void> {
  if (!Array.isArray(files) || files.some((f) => typeof f !== 'string')) throw new Error('Niepoprawna lista plików.')
  if (!files.length) return
  const root = path.resolve(cwd)
  const safe = files.map((f) => {
    const rel = path.relative(root, path.resolve(root, f))
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Ścieżka poza katalogiem projektu.')
    return rel.split(path.sep).join('/')
  })
  const untracked = new Set(
    (await git(cwd, ['--literal-pathspecs', 'ls-files', '--others', '--exclude-standard', '-z', '--', ...safe]))
      .split('\0')
      .filter(Boolean)
  )
  const tracked = safe.filter((f) => !untracked.has(f))
  if (tracked.length)
    await git(cwd, ['--literal-pathspecs', 'restore', '--worktree', '--', ...tracked]).catch(() =>
      git(cwd, ['--literal-pathspecs', 'checkout', '--', ...tracked])
    )
  for (const f of untracked) fs.rmSync(path.join(root, f), { force: true })
}

const SEP = '\x1f'

export async function log(cwd: string, limit = 300, all = true): Promise<GitCommit[]> {
  if (!Number.isInteger(limit) || limit < 1) limit = 300
  const args = [
    'log',
    `-n${limit}`,
    '--date-order',
    `--pretty=format:%H${SEP}%P${SEP}%an${SEP}%ae${SEP}%aI${SEP}%s${SEP}%D`
  ]
  if (all) args.push('--all')
  const out = await git(cwd, args).catch(() => '')
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [hash, parents, author, email, date, subject, refs] = line.split(SEP)
      return {
        hash,
        parents: parents ? parents.split(' ') : [],
        author,
        email,
        date,
        subject,
        refs: refs
          ? refs
              .split(', ')
              .map((r) => r.replace('HEAD -> ', ''))
              .filter(Boolean)
          : []
      }
    })
}

export async function branches(cwd: string) {
  const local = (await git(cwd, ['branch', '--format=%(refname:short)'])).split('\n').filter(Boolean)
  const remote = (await git(cwd, ['branch', '-r', '--format=%(refname:short)']).catch(() => ''))
    .split('\n')
    .filter((b) => b && !b.endsWith('/HEAD'))
  const current = (await git(cwd, ['branch', '--show-current'])).trim()
  return { current, local, remote }
}

export async function checkout(cwd: string, branch: string, create = false): Promise<void> {
  await git(cwd, create ? ['switch', '-c', branch] : ['switch', branch])
}

export async function commit(cwd: string, message: string): Promise<{ hash: string }> {
  const clean = typeof message === 'string' ? stripTrailers(message).trim() : ''
  if (!clean) throw new Error('Pusta wiadomość commita.')
  await git(cwd, ['commit', '-F', '-'], clean + '\n')
  return { hash: (await git(cwd, ['rev-parse', '--short', 'HEAD'])).trim() }
}

export async function push(cwd: string): Promise<string> {
  guard('git-sync')
  const r = await run('git', ['push', '-u', 'origin', 'HEAD'], { cwd, timeout: 120_000 })
  if (r.code !== 0) throw new Error(r.stderr.trim())
  return (r.stderr + r.stdout).trim()
}

export async function pull(cwd: string): Promise<string> {
  guard('git-sync')
  const r = await run('git', ['pull', '--ff-only'], { cwd, timeout: 120_000 })
  if (r.code !== 0) throw new Error(r.stderr.trim())
  return (r.stdout + r.stderr).trim()
}

export async function excludeLocally(cwd: string, pattern: string): Promise<void> {
  const gitDir = (await git(cwd, ['rev-parse', '--git-common-dir']).catch(() => '')).trim()
  if (!gitDir) return
  const file = path.resolve(cwd, gitDir, 'info', 'exclude')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (fs.lstatSync(path.dirname(file)).isSymbolicLink() || (stat && !stat.isFile())) return
  const current = stat ? fs.readFileSync(file, 'utf8') : ''
  if (current.split('\n').includes(pattern)) return
  const fd = fs.openSync(
    file,
    fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT | (fs.constants.O_NOFOLLOW ?? 0)
  )
  try {
    fs.writeSync(fd, `${current.endsWith('\n') || !current ? '' : '\n'}${pattern}\n`)
  } finally {
    fs.closeSync(fd)
  }
}

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

const resolves = async (cwd: string, ref: string): Promise<boolean> =>
  (await run('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd })).code === 0

export async function reviewBase(cwd: string, preferred?: string): Promise<string | undefined> {
  const names = [preferred, 'main', 'master'].filter((b): b is string => !!b)
  const refs = names.flatMap((name) => [`origin/${name}`, name])
  const found = await Promise.all(refs.map((ref) => resolves(cwd, ref)))
  return refs.find((_, i) => found[i])
}

export async function reviewFiles(
  cwd: string,
  scope: ReviewScope,
  preferredBase?: string
): Promise<{ base?: string; files: ReviewFile[] }> {
  let from = (await resolves(cwd, 'HEAD')) ? 'HEAD' : EMPTY_TREE
  let base: string | undefined
  if (scope === 'merge-request') {
    base = await reviewBase(cwd, preferredBase)
    if (base && from === 'HEAD') {
      const mb = (await run('git', ['merge-base', base, 'HEAD'], { cwd })).stdout.trim()
      if (mb) from = mb
    }
  }
  const text = await git(cwd, ['diff', '--no-color', '--no-ext-diff', '-M', '--unified=3', from, '--'])
  const files = parseUnifiedDiff(text).map(withFingerprint)
  const seen = new Set(files.map((f) => f.path))
  const untracked = (await git(cwd, ['ls-files', '--others', '--exclude-standard', '-z']).catch(() => ''))
    .split('\0')
    .filter((f) => f && !seen.has(f))
  for (const file of untracked) {
    if (files.length >= REVIEW_LIMITS.files) break
    try {
      const full = path.join(cwd, file)
      const stat = fs.statSync(full)
      if (!stat.isFile()) continue
      files.push(addedFile(file, stat.size > REVIEW_LIMITS.fileBytes ? null : fs.readFileSync(full, 'utf8')))
    } catch {}
  }
  return {
    ...(base ? { base } : {}),
    files: files.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).slice(0, REVIEW_LIMITS.files)
  }
}

export async function snapshotTree(cwd: string): Promise<string | undefined> {
  const gitDir = (await run('git', ['rev-parse', '--git-dir'], { cwd })).stdout.trim()
  if (!gitDir) return undefined
  const index = path.join(os.tmpdir(), `skribly-snapshot-${randomUUID()}.index`)
  try {
    const real = path.resolve(cwd, gitDir, 'index')
    if (fs.existsSync(real)) fs.copyFileSync(real, index)
    const env = { GIT_INDEX_FILE: index }
    const added = await run('git', ['add', '-A', '--ignore-errors', '.'], { cwd, env, timeout: 60_000 })
    if (added.code !== 0 && !fs.existsSync(index)) return undefined
    const tree = await run('git', ['write-tree'], { cwd, env })
    return tree.code === 0 ? tree.stdout.trim() || undefined : undefined
  } finally {
    fs.rmSync(index, { force: true })
  }
}

export const isCommit = (cwd: string, hash: string): Promise<boolean> => resolves(cwd, hash)

export async function reviewTurnFiles(cwd: string, tree: string): Promise<ReviewFile[]> {
  const now = await snapshotTree(cwd)
  return now ? reviewObjects(cwd, tree, now) : []
}

export async function reviewObjects(cwd: string, from: string, to: string): Promise<ReviewFile[]> {
  if (from === to) return []
  const text = await git(cwd, ['diff', '--no-color', '--no-ext-diff', '-M', '--unified=3', from, to, '--'])
  return parseUnifiedDiff(text)
    .map(withFingerprint)
    .toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .slice(0, REVIEW_LIMITS.files)
}

export async function headSha(cwd: string): Promise<string | undefined> {
  if (!(await isRepo(cwd))) return undefined
  const sha = (await git(cwd, ['rev-parse', 'HEAD']).catch(() => '')).trim()
  return /^[0-9a-f]{7,40}$/i.test(sha) ? sha : undefined
}

export async function restoreTo(cwd: string, sha: string): Promise<void> {
  if (!(await isRepo(cwd))) throw new Error('Not a git repository')
  if (!/^[0-9a-f]{7,40}$/i.test(sha.trim())) throw new Error('Invalid revision')
  if (!(await resolves(cwd, sha.trim()))) throw new Error('Unknown revision')
  await git(cwd, ['reset', '--hard', sha.trim()])
}
