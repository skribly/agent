/*
 * Integrates project settings and commands with the Cursor editor.
 * It detects Cursor, resolves its command line tools, and manages Cursor rules for projects.
 * Cursor integration: app detection, the `cursor` and `cursor-agent` commands, project rules (.cursor/rules/*.mdc, markdown
 * with a YAML header of description, globs and alwaysApply) and opening a project. On first launch (no settings.json) with
 * Cursor present and no VS Code, Cursor becomes the default editor. Rules are read, written and removed only below a
 * real `.cursor/rules` folder (contained.ts): a linked folder or rule file of a cloned repository is never followed.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { CursorInfo, CursorRule, CursorRuleInput } from '@shared/types'
import { run, which, windowsCommand } from '../env'
import { dataDir } from '../store'
import { inside, replaceFile } from './contained'
import { getSettings, setSettings } from './settings'
import { getProject } from './projects'
import { editorCli } from './themes'

export const CURSOR_AGENT_INSTALL =
  process.platform === 'win32'
    ? 'irm https://cursor.com/install?win32=true | iex'
    : 'curl https://cursor.com/install -fsS | bash'

const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')

function appCandidates(): string[] {
  if (process.platform === 'darwin')
    return ['/Applications/Cursor.app', path.join(os.homedir(), 'Applications', 'Cursor.app')]
  if (process.platform === 'win32') return [path.join(localAppData, 'Programs', 'cursor', 'Cursor.exe')]
  return ['/opt/Cursor/cursor', '/usr/share/cursor/cursor', '/opt/cursor/cursor']
}

export function cursorApp(): string | undefined {
  return appCandidates().find((p) => fs.existsSync(p))
}

function cursorAgentPath(): string | undefined {
  return (
    which('cursor-agent') || [path.join(os.homedir(), '.local', 'bin', 'cursor-agent')].find((p) => fs.existsSync(p))
  )
}

export async function cursorInfo(): Promise<CursorInfo> {
  const agent = cursorAgentPath()
  let agentVersion: string | undefined
  if (agent) {
    const r = await run(agent, ['--version'], { timeout: 8000 })
    agentVersion = r.code === 0 ? r.stdout.trim().split('\n')[0] : undefined
  }
  const cli = editorCli('cursor')
  return {
    app: cursorApp() || (cli ? path.dirname(cli) : undefined),
    cli,
    agent,
    agentVersion,
    installCommand: CURSOR_AGENT_INSTALL,
    isEditor: getSettings().editor === 'cursor'
  }
}

export async function cursorOpenProject(projectId: string): Promise<void> {
  const dir = getProject(projectId).path
  const cli = editorCli('cursor')
  if (cli) {
    const command = windowsCommand(cli, [dir])
    spawn(command.file, command.args, {
      detached: true,
      stdio: 'ignore',
      windowsVerbatimArguments: command.windowsVerbatimArguments
    }).unref()
    return
  }
  if (process.platform === 'darwin' && cursorApp()) {
    const r = await run('open', ['-a', 'Cursor', dir])
    if (r.code !== 0) throw new Error(r.stderr.trim() || 'Nie udało się otworzyć Cursora.')
    return
  }
  throw new Error(
    "Nie znaleziono Cursora. Zainstaluj go z cursor.com albo dodaj polecenie `cursor` do PATH (w Cursorze: „Shell Command: Install 'cursor' command”)."
  )
}

const unquote = (v: string) => v.trim().replace(/^(['"])(.*)\1$/, '$2')

export function parseMdc(text: string): Pick<CursorRule, 'description' | 'globs' | 'alwaysApply' | 'body'> {
  const src = text.replace(/\r\n/g, '\n')
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(src)
  if (!m) return { description: '', globs: '', alwaysApply: false, body: src }
  const meta: Record<string, string> = {}
  let last = ''
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line)
    if (kv) {
      last = kv[1]
      meta[last] = kv[2]
    } else if (last && /^\s+-\s*/.test(line)) {
      meta[last] = [meta[last], unquote(line.replace(/^\s+-\s*/, ''))].filter(Boolean).join(',')
    }
  }
  return {
    description: unquote(meta.description || ''),
    globs: unquote(meta.globs || '')
      .replace(/^\[(.*)\]$/, '$1')
      .split(',')
      .map((g) => unquote(g))
      .filter(Boolean)
      .join(','),
    alwaysApply: /^true$/i.test((meta.alwaysApply || '').trim()),
    body: m[2].replace(/^\n+/, '')
  }
}

const foldLineBreaks = (space: string) => (space.includes('\n') ? ' ' : space)

const oneLine = (s: string) => s.replace(/\s+/g, foldLineBreaks).trim()

export function serializeMdc(rule: Pick<CursorRule, 'description' | 'globs' | 'alwaysApply' | 'body'>): string {
  return `---\ndescription: ${oneLine(rule.description)}\nglobs: ${oneLine(rule.globs)}\nalwaysApply: ${rule.alwaysApply}\n---\n${rule.body.replace(/^\n+/, '')}${rule.body.endsWith('\n') ? '' : '\n'}`
}

export const slugRule = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')

const rulesDir = (projectId: string) => path.join(getProject(projectId).path, '.cursor', 'rules')

function safeFile(projectId: string, file: string): string[] {
  if (typeof file !== 'string') throw new Error('Reguła musi leżeć w .cursor/rules i mieć rozszerzenie .mdc.')
  const root = getProject(projectId).path
  const dir = rulesDir(projectId)
  const full = path.resolve(root, file)
  if (!full.startsWith(dir + path.sep) || !full.endsWith('.mdc'))
    throw new Error('Reguła musi leżeć w .cursor/rules i mieć rozszerzenie .mdc.')
  return path.relative(root, full).split(path.sep)
}

export function cursorRules(projectId: string): CursorRule[] {
  const root = getProject(projectId).path
  let dir: string | undefined
  try {
    dir = inside(root, ['.cursor', 'rules'], 'dir')
  } catch {
    return []
  }
  const out: CursorRule[] = []
  if (!dir) return out
  const walk = (d: string, depth: number) => {
    if (depth > 3 || !fs.existsSync(d)) return
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name)
      if (e.isDirectory()) walk(full, depth + 1)
      else if (e.isFile() && e.name.endsWith('.mdc')) {
        try {
          out.push({
            file: path.relative(root, full).split(path.sep).join('/'),
            name: e.name.replace(/\.mdc$/, ''),
            ...parseMdc(fs.readFileSync(full, 'utf8'))
          })
        } catch {}
      }
    }
  }
  walk(dir, 0)
  return out.toSorted((a, b) => a.file.localeCompare(b.file))
}

export function cursorRuleSave(projectId: string, input: CursorRuleInput): CursorRule {
  const root = getProject(projectId).path
  if (!input || typeof input !== 'object') throw new Error('Podaj nazwę reguły (litery, cyfry, myślniki).')
  let file = input.file
  if (!file) {
    if (typeof input.name !== 'string') throw new Error('Podaj nazwę reguły (litery, cyfry, myślniki).')
    const slug = slugRule(input.name)
    if (!slug) throw new Error('Podaj nazwę reguły (litery, cyfry, myślniki).')
    file = `.cursor/rules/${slug}.mdc`
    if (fs.existsSync(path.join(root, file))) throw new Error(`Reguła ${slug}.mdc już istnieje.`)
  }
  const rule = { description: input.description, globs: input.globs, alwaysApply: input.alwaysApply, body: input.body }
  const full = replaceFile(root, safeFile(projectId, file), serializeMdc(rule))
  return { file: path.relative(root, full).split(path.sep).join('/'), name: path.basename(full, '.mdc'), ...rule }
}

export function cursorRuleRemove(projectId: string, file: string): void {
  const target = inside(getProject(projectId).path, safeFile(projectId, file), 'file')
  if (target) fs.rmSync(target, { force: true })
}

export function autoEditorDefault(): void {
  if (fs.existsSync(path.join(dataDir(), 'settings.json'))) return
  const hasCursor = Boolean(cursorApp() || editorCli('cursor'))
  const hasVsCode =
    Boolean(editorCli('vscode')) ||
    (process.platform === 'darwin' && fs.existsSync('/Applications/Visual Studio Code.app'))
  if (hasCursor && !hasVsCode) setSettings({ editor: 'cursor' })
}
