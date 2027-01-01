/*
 * Manages configured coding agents and their project-specific specifications.
 * It discovers agent definitions, resolves their paths, and supplies metadata for sessions and tools.
 * Newer agents use flags checked in their READMEs and sources; Kimi Code CLI has no confirmed headless mode, and Goose in
 * `run` mode approves tools itself, so it has no read-only mode. Claude Code may be installed outside PATH (locally, in an
 * editor extension or in the Claude app), so the program path is looked up in PATH first and then in known install places.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { PermissionMode } from '@shared/permission-mode'
import { claudePermissionFlag, fromAllowEdits } from '@shared/permission-mode'
import type { AgentId, AgentInfo, CustomAgent, SessionKind } from '@shared/types'
import { refreshPath, run, which } from '../env'
import { getSettings } from './settings'

interface AgentSpec {
  id: AgentId
  name: string
  vendor: string
  command: string
  install: string
  installWindows?: string
  docs: string
  color: string
  headless: boolean
  interactive: (prompt?: string) => string[]
  headlessArgs: (prompt: string, allowEdits: boolean, sessionId?: string, mode?: PermissionMode) => string[]
  json: boolean
  resumeArgs?: (id: string) => string[]
  sessionArgs?: (id: string) => string[]
  modelArgs?: (model: string) => string[]
  modelCommand?: 'argument' | 'picker'
  effortArgs?: (level: string) => string[]
  remoteArgs?: string[]
  stopKey?: string
}

const CTRL_C = '\u0003'

const CURSOR_MODE: Record<PermissionMode, string[]> = {
  supervised: ['--mode', 'ask'],
  'accept-edits': [],
  auto: ['--auto-review'],
  full: ['--force']
}
const ANTIGRAVITY_MODE: Record<PermissionMode, string[]> = {
  supervised: ['--mode', 'plan'],
  'accept-edits': ['--mode', 'accept-edits'],
  auto: ['--mode', 'auto'],
  full: ['--dangerously-skip-permissions']
}
const CODEX_MODE: Record<PermissionMode, string[]> = {
  supervised: ['--sandbox', 'read-only'],
  'accept-edits': ['--sandbox', 'workspace-write'],
  auto: ['--sandbox', 'workspace-write'],
  full: ['--dangerously-bypass-approvals-and-sandbox']
}

export const AGENTS: AgentSpec[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    vendor: 'Anthropic',
    command: 'claude',
    color: '#D97757',
    headless: true,
    json: true,
    install: 'npm install -g @anthropic-ai/claude-code',
    docs: 'https://docs.claude.com/en/docs/claude-code/overview',
    interactive: (p) => (p ? [p] : []),
    resumeArgs: (id) => ['--resume', id],
    sessionArgs: (id) => ['--session-id', id],
    modelArgs: (m) => ['--model', m],
    modelCommand: 'argument',
    effortArgs: (level) => ['--effort', level],
    remoteArgs: ['--remote-control'],
    headlessArgs: (p, edits, session, mode) => [
      '-p',
      p,
      '--output-format',
      'stream-json',
      '--verbose',
      '--permission-mode',
      claudePermissionFlag(mode ?? fromAllowEdits(edits)),
      ...(session ? ['--resume', session] : [])
    ]
  },
  {
    id: 'codex',
    name: 'Codex CLI',
    vendor: 'OpenAI',
    command: 'codex',
    color: '#10A37F',
    headless: true,
    json: true,
    install: 'npm install -g @openai/codex',
    docs: 'https://developers.openai.com/codex/cli',
    interactive: (p) => (p ? [p] : []),
    resumeArgs: (id) => ['resume', id],
    modelArgs: (m) => ['-m', m],
    modelCommand: 'picker',
    headlessArgs: (p, edits, session, mode) => [
      'exec',
      '--json',
      ...CODEX_MODE[mode ?? fromAllowEdits(edits)],
      ...(session ? ['resume', session] : []),
      p
    ]
  },
  {
    id: 'cursor',
    name: 'Cursor Agent',
    vendor: 'Anysphere',
    command: 'cursor-agent',
    color: '#7C8CF8',
    stopKey: CTRL_C,
    headless: true,
    json: true,
    install: 'curl https://cursor.com/install -fsS | bash',
    installWindows: 'irm "https://cursor.com/install?win32=true" | iex',
    docs: 'https://docs.cursor.com/en/cli/overview',
    interactive: (p) => (p ? [p] : []),
    resumeArgs: (id) => ['--resume', id],
    modelArgs: (m) => ['--model', m],
    modelCommand: 'argument',
    headlessArgs: (p, edits, session, mode) => [
      '-p',
      p,
      '--output-format',
      'stream-json',
      '--trust',
      ...CURSOR_MODE[mode ?? fromAllowEdits(edits)],
      ...(session ? ['--resume', session] : [])
    ]
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    vendor: 'Google',
    command: 'gemini',
    color: '#4C8DF6',
    headless: true,
    json: false,
    install: 'npm install -g @google/gemini-cli',
    docs: 'https://github.com/google-gemini/gemini-cli',
    interactive: (p) => (p ? ['-i', p] : []),
    modelArgs: (m) => ['-m', m],
    modelCommand: 'picker',
    headlessArgs: (p, edits) => ['-p', p, ...(edits ? ['--approval-mode', 'auto_edit'] : [])]
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    vendor: 'SST',
    command: 'opencode',
    color: '#F5B653',
    headless: true,
    json: false,
    install: 'npm install -g opencode-ai',
    docs: 'https://opencode.ai/docs',
    interactive: () => [],
    resumeArgs: (id) => ['--session', id],
    modelArgs: (m) => ['-m', m],
    headlessArgs: (p) => ['run', p]
  },
  {
    id: 'copilot',
    name: 'Copilot CLI',
    vendor: 'GitHub',
    command: 'copilot',
    color: '#8B5CF6',
    headless: true,
    json: false,
    install: 'npm install -g @github/copilot',
    docs: 'https://docs.github.com/copilot/how-tos/use-copilot-agents/use-copilot-cli',
    interactive: (p) => (p ? ['-i', p] : []),
    resumeArgs: (id) => [`--resume=${id}`],
    modelArgs: (m) => ['--model', m],
    headlessArgs: (p, edits) => ['-p', p, ...(edits ? ['--allow-all-tools'] : [])]
  },
  {
    id: 'aider',
    name: 'Aider',
    vendor: 'Aider',
    command: 'aider',
    color: '#14B8A6',
    stopKey: CTRL_C,
    headless: true,
    json: false,
    install: 'python -m pip install aider-install && aider-install',
    docs: 'https://aider.chat/docs/',
    interactive: () => [],
    modelArgs: (m) => ['--model', m],
    headlessArgs: (p, edits) => ['--message', p, '--yes-always', ...(edits ? [] : ['--dry-run'])]
  },
  {
    id: 'amp',
    name: 'Amp',
    vendor: 'Sourcegraph',
    command: 'amp',
    color: '#E5484D',
    headless: true,
    json: false,
    install: 'npm install -g @ampcode/cli',
    docs: 'https://ampcode.com/manual',
    interactive: () => [],
    headlessArgs: (p) => ['-x', p]
  },
  {
    id: 'droid',
    name: 'Droid',
    vendor: 'Factory',
    command: 'droid',
    color: '#F97316',
    headless: true,
    json: false,
    install: 'curl -fsSL https://app.factory.ai/cli | sh',
    docs: 'https://docs.factory.ai/cli/getting-started/overview',
    interactive: (p) => (p ? [p] : []),
    resumeArgs: (id) => ['--resume', id],
    modelArgs: (m) => ['-m', m],
    headlessArgs: (p, edits) => ['exec', ...(edits ? ['--auto', 'low'] : []), p]
  },
  {
    id: 'qwen',
    name: 'Qwen Code',
    vendor: 'Alibaba',
    command: 'qwen',
    color: '#615CED',
    headless: true,
    json: false,
    install: 'npm install -g @qwen-code/qwen-code',
    docs: 'https://github.com/QwenLM/qwen-code',
    interactive: (p) => (p ? ['-i', p] : []),
    resumeArgs: (id) => ['--resume', id],
    modelArgs: (m) => ['-m', m],
    headlessArgs: (p, edits) => ['-p', p, ...(edits ? ['--approval-mode', 'auto-edit'] : [])]
  },
  {
    id: 'goose',
    name: 'Goose',
    vendor: 'Block',
    command: 'goose',
    color: '#A3A3A3',
    stopKey: CTRL_C,
    headless: true,
    json: false,
    install: 'curl -fsSL https://github.com/block/goose/releases/download/stable/download_cli.sh | bash',
    docs: 'https://block.github.io/goose/',
    interactive: (p) => (p ? ['run', '-s', '-t', p] : ['session']),
    resumeArgs: (id) => ['session', '--resume', '--session-id', id],
    headlessArgs: (p) => ['run', '--no-session', '-t', p]
  },
  {
    id: 'crush',
    name: 'Crush',
    vendor: 'Charm',
    command: 'crush',
    color: '#EC4899',
    headless: true,
    json: false,
    install: 'brew install charmbracelet/tap/crush',
    docs: 'https://github.com/charmbracelet/crush',
    interactive: () => [],
    resumeArgs: (id) => ['--session', id],
    headlessArgs: (p) => ['run', '--quiet', p]
  },
  {
    id: 'kimi',
    name: 'Kimi CLI',
    vendor: 'Moonshot AI',
    command: 'kimi',
    color: '#3B82F6',
    headless: false,
    json: false,
    install: 'npm install -g @moonshot-ai/kimi-code',
    docs: 'https://github.com/MoonshotAI/kimi-cli',
    interactive: () => [],
    resumeArgs: (id) => ['--session', id],
    headlessArgs: (p) => ['--print', '-p', p]
  },
  {
    id: 'grok',
    name: 'Grok Build',
    vendor: 'xAI',
    command: 'grok',
    color: '#94A3B8',
    stopKey: CTRL_C,
    headless: true,
    json: false,
    install: 'curl -fsSL https://x.ai/cli/unified/install.sh | bash',
    installWindows: 'irm https://x.ai/cli/unified/install.ps1 | iex',
    docs: 'https://docs.grok.com/build/overview',
    interactive: (p) => (p ? [p] : []),
    resumeArgs: (id) => ['--resume', id],
    modelArgs: (m) => ['--model', m],
    effortArgs: (level) => ['--effort', level],
    headlessArgs: (p, edits) => ['-p', p, ...(edits ? ['--permission-mode', 'acceptEdits'] : [])]
  },
  {
    id: 'antigravity',
    name: 'Antigravity CLI',
    vendor: 'Google',
    command: 'agy',
    color: '#34A853',
    headless: true,
    json: true,
    install: 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    installWindows: 'irm https://antigravity.google/cli/install.ps1 | iex',
    docs: 'https://antigravity.google/docs/cli/overview',
    interactive: (p) => (p ? ['-i', p] : []),
    resumeArgs: (id) => ['--conversation', id],
    modelArgs: (m) => ['--model', m],
    headlessArgs: (p, edits, session, mode) => [
      '-p',
      p,
      '--output-format',
      'stream-json',
      ...(mode || edits ? ANTIGRAVITY_MODE[mode ?? 'accept-edits'] : []),
      ...(session ? ['--conversation', session] : [])
    ]
  }
]

export const installCommandOf = (spec: AgentSpec, platform: NodeJS.Platform = process.platform): string =>
  (platform === 'win32' && spec.installWindows) || spec.install

export const agentSpec = (id: AgentId): AgentSpec => {
  const spec = AGENTS.find((a) => a.id === id)
  if (!spec) throw new Error(`Nieznany agent: ${id}`)
  return spec
}

export const isCustomKind = (kind: SessionKind): kind is `custom:${string}` => kind.startsWith('custom:')

export function customAgent(kind: SessionKind): CustomAgent | undefined {
  if (!isCustomKind(kind)) return undefined
  return (getSettings().customAgents || []).find((a) => a.id === kind.slice(7))
}

const newestIn = (dir: string, rel: string): string | undefined => {
  try {
    return fs
      .readdirSync(dir)
      .map((name) => path.join(dir, name, rel))
      .filter((file) => fs.existsSync(file))
      .toSorted((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]
  } catch {
    return undefined
  }
}

function claudeFallbacks(): string[] {
  const home = os.homedir()
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude'
  const found = [path.join(home, '.claude', 'local', exe), path.join(home, '.local', 'bin', exe)]
  for (const editor of ['.vscode', '.cursor', '.windsurf', '.vscode-oss']) {
    const dir = path.join(home, editor, 'extensions')
    try {
      const ext = fs
        .readdirSync(dir)
        .filter((name) => name.startsWith('anthropic.claude-code-'))
        .map((name) => path.join(dir, name, 'resources', 'native-binary', exe))
        .filter((file) => fs.existsSync(file))
        .toSorted((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]
      if (ext) found.push(ext)
    } catch {}
  }
  if (process.platform === 'darwin') {
    const desktop = newestIn(
      path.join(home, 'Library', 'Application Support', 'Claude', 'claude-code'),
      'claude.app/Contents/MacOS/claude'
    )
    if (desktop) found.push(desktop)
  }
  return found.filter((file) => fs.existsSync(file))
}

export function resolveAgent(id: AgentId): string | undefined {
  return which(agentSpec(id).command) || (id === 'claude' ? claudeFallbacks()[0] : undefined)
}

async function describeAgent(spec: (typeof AGENTS)[number]): Promise<AgentInfo> {
  const found = resolveAgent(spec.id)
  let version: string | undefined
  if (found) {
    const r = await run(found, ['--version'], { timeout: 8000 })
    version =
      (r.stdout || r.stderr)
        .trim()
        .split('\n')[0]
        ?.replace(/^[^0-9]*/, '')
        .slice(0, 40) || undefined
  }
  const {
    interactive: _i,
    headlessArgs: _h,
    json: _j,
    resumeArgs: _r,
    sessionArgs: _s,
    modelArgs: _m,
    modelCommand: _c,
    effortArgs: _e,
    remoteArgs: _a,
    installWindows: _w,
    ...info
  } = spec
  return { ...info, install: installCommandOf(spec), installed: Boolean(found), path: found, version }
}

let cache: { at: number; list: AgentInfo[] } | undefined

export async function detectAgents(force = false): Promise<AgentInfo[]> {
  if (!force && cache && Date.now() - cache.at < 5 * 60_000) return cache.list
  if (force) await refreshPath()
  const list = await Promise.all(AGENTS.map(describeAgent))
  cache = { at: Date.now(), list }
  return list
}

export function agentPath(id: AgentId): string {
  const found = resolveAgent(id)
  if (!found)
    throw new Error(`${agentSpec(id).name} nie jest zainstalowany. Instalacja: ${installCommandOf(agentSpec(id))}`)
  return found
}
