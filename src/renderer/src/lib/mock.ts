/*
 * Implements the in-browser mock of the main process API with realistic project data.
 * It is used by demo mode to provide projects, agents, tasks, Git data, audits, and settings.
 *
 * Demo mode: the interface opened in a plain browser (no Electron) gets a fake main process here. The data
 * looks real (projects, agent terminals, tasks, git history, audits, pipelines) so the whole app can be
 * viewed and README screenshots made. Nothing leaves the browser tab. Calls resolve after a short delay, not
 * in the same frame, like through IPC, and random numbers come from a repeatable generator, so the git
 * history is the same on every open. Settings persist in localStorage when it is available, else stay in
 * memory. ?lang=en (or another code) in the demo address selects the language for screenshots, and
 * ?demo=long,herdr-stopped shows states the default demo does not (long names, gaps, errors; no-project starts
 * with no project, as on a first start; many-plugins lists every plugin as installed). Projects
 * "added" in demo mode are fake, since a browser has no folder picker. Terminals: per CLI looks, simulated
 * sessions (a command that needs consent puts the session in blocked; a turn counter lets Ctrl+C or closing
 * interrupt the playback), scenarios of agent work and a shell. Git history is built from steps (a commit on
 * a branch, from, merge) with rising dates, hashes from a seed and refs at the branch tips, like git log
 * --all --date-order. A file without a hand-written diff gets a plausible skeleton by extension and a HEAD
 * version a few lines shorter, so the diff has something to show. Themes are built in VS Code format from a
 * few colors, so switching really works. Docker: containers of three demo projects, where the api-django
 * worker falls into a restart loop and an alert arrives now and then. The app version and the update check show the
 * version of package.json, so the status bar of screenshots names the real release. Translations in the demo: the English
 * dictionary of the app, and other languages through Google Translate straight from the browser (a GET with
 * the batch in the address, since a POST fails CORS; no-cors, because only a response matters and a 429
 * still means online), cached in localStorage. Task management is in memory until the page is refreshed.
 * Codex keeps MCP servers only in ~/.codex/config.toml. Some sessions are visible from the start in various
 * states (done, blocked, working, idle), so the Agents view is not empty. Visual regression keeps its baselines in
 * memory and paints SVG stand-ins for the shots. People, tracker project names and labels come from the shared demo cast
 * of Skribly (./mock-cast), in Polish or, in any other demo language, in English. Typed into an agent pane of the demo,
 * `/limit` shows a usage limit and `/message` two messages people wrote in Skribly Tracker.
 */

import { resetTime } from '@shared/usage-limit'
import type { InstallScreen } from '@shared/install-screen'
import type { PaneMessage } from '@shared/pane-message'
import { fetchJsonWith, googleUrl, isLangCode, normalizeKey, translateTexts } from '@shared/i18n'
import { guardAnswer, parseApproval } from '@shared/approval'
import type { CommitFile } from '@shared/commit-files'
import type { WorkRecordMode } from '@shared/work-record'
import type { AcpTranscript } from '@shared/acp-pane'
import { checkTranslation, hasErrors } from '@shared/i18n-check'
import { paneChanges } from '@shared/pane-changes'
import { pipelineWorkId } from '@shared/pipeline-writers'
import { DEFAULT_EXPERIMENTAL } from '@shared/settings-experimental'
import { DEFAULT_COMPACT_AT } from '@shared/compact'
import { DEFAULT_PROMPTS, normalizePrompts } from '@shared/prompt-suggest'
import type { LocalSkill } from '@shared/skill-colon-expand'
import { DEFAULT_PREFERENCES, normalizePreferences } from '@shared/preferences'
import { cleanLabels, labelKey, type TaskLabels } from '@shared/task-labels'
import {
  providerEntry,
  validateProvider,
  type OpencodeProviderInfo,
  type OpencodeProviderInput
} from '@shared/opencode-provider'
import {
  meaningLine,
  nextMark,
  seenMark,
  snapshotOf,
  unseenMark,
  type AttentionMark,
  type AttentionMarks
} from '@shared/attention'
import { hideSnoozed, patchPark, type SessionParks } from '@shared/session-park'
import type { SessionWarning, SessionWarnings } from '@shared/session-warnings'
import { orderParks } from '@shared/session-order'
import { archiveMark, type ArchivedTerminal } from '@shared/session-archive'
import { DEFAULT_ACCESSIBILITY, migrateSettings, normalizeAccessibility } from '@shared/accessibility'
import { sanitizeNote, sortNotes, type DiffNote } from '@shared/diff-notes'
import { EMPTY_SNAPSHOT } from '@shared/agent-policy'
import type {
  DockerAlert,
  DockerContainer,
  DockerImage,
  CursorRule,
  InstallPlan,
  AgentId,
  AgentInfo,
  Api,
  AuditFinding,
  AuditReport,
  ChatEvent,
  ClaudePlugin,
  ExtPluginInfo,
  CommitProposal,
  ControlInfo,
  RemoteInfo,
  GuestShareInfo,
  DashboardData,
  DesignDownload,
  DetectionExplain,
  FileNode,
  GitCommit,
  GitFile,
  GitStatus,
  HistoryResult,
  HistorySession,
  InstalledExtension,
  LocalTask,
  MarketExtension,
  McpAgent,
  McpServer,
  McpSpec,
  Pipeline,
  PipelineRun,
  PipelineStep,
  PluginCatalog,
  PluginScope,
  Project,
  ProjectConfig,
  SessionKind,
  Settings,
  Severity,
  SkillInfo,
  ProjectSkillsState,
  SkillsRepoState,
  SkillTarget,
  Task,
  TaskFile,
  TerminalCreate,
  TerminalInfo,
  TerminalStatus,
  ThemeData,
  ThemeInfo,
  TrackerAccount,
  UsageDay,
  UsageReport,
  UsageRow,
  UsageAgent,
  UsageBoard,
  UsageBoardRow,
  UsageSource,
  UserLanguage,
  Worktree
} from '@shared/types'
import { BUILTIN_THEMES, themeToVars } from '@shared/themes'
import {
  AdditionError,
  additionTokens,
  checkAddition,
  checkReport,
  technologyName,
  type Addition,
  type AdditionItem
} from '@shared/additions'
import { normalizePipeline, pruneLayout, upsertPipeline } from '@shared/pipeline-layout'
import { dayTotals, emptyDay, markDay, nextPaneRun, paneMark, type HarnessMark, type PaneRun } from '@shared/harness'
import { emitLocal } from './api'
import { version as APP_VERSION } from '../../../../package.json'
import type { PrWatch } from '@shared/pr-watch'
import { allRepos, findRepo } from '@shared/project-repos'
import { isProblem, makeAlert } from '@shared/docker'
import { parseSchedule, type AppSchedule } from '@shared/app-schedule'
import {
  BOARD_PERIODS,
  DEFAULT_KINDS,
  DEFAULT_PERIOD,
  buildCoverage,
  lastDays,
  localDay,
  sumKinds,
  zoneName
} from '@shared/usage'
import { DEFAULT_COST, addCost, effectivePrices, emptyCost, normalizeCost, requestUsd, rowCost } from '@shared/cost'
import { createVcsMockApi } from './mock-vcs'
import { createWorktreesMockApi } from './mock-worktrees'
import { createResourcesMockApi } from './mock-resources'
import { createWorkMockApi } from './mock-work'
import { createPlanMockApi } from './mock-plan'
import { createGuardMockApi } from './mock-guard'
import { createDraftsMockApi, liftMockQueueItem } from './mock-drafts'
import { createRecentMockApi } from './mock-recent'
import { createPoolMockApi } from './mock-pool'
import { createTokensMockApi } from './mock-tokens'
import { createLimitsMockApi } from './mock-limits'
import { createProfilesMockApi } from './mock-profiles'
import { createForkMockApi } from './mock-fork'
import { createTrackerWatchMockApi, DEMO_CHANGE_COMMENT } from './mock-tracker-watch'
import { stageDef, stagePrompt, type TaskSize } from '@shared/task-stages'

const DEMO_SIZES: Record<string, TaskSize> = { 'WEB-142': 'medium', '2047': 'small', 'WEB-151': 'large' }
import { createDocsMockApi } from './mock-docs'
import { CAST_LABELS, castHandle, castLabel, castPerson, castProject, castText } from './mock-cast'
import type { CastLabelKey, CastPersonKey, CastProjectKey } from './mock-cast'
import { taskItemKey, type ProjectLabels } from '@shared/labels'
import { matchesScope } from '@shared/history'
import { MessageHits, searchTerms } from '@shared/history-search'
import type { TranscriptMessage } from '@shared/history-import'
import { mockRangeChanges, mockReviewData, mockReviewMark, mockTurns, type MockChange } from './mock-review'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const HOME = '~'
const mockHooks: Record<'claude' | 'gemini' | 'codex' | 'cursor', 'none' | 'installed'> = {
  claude: 'none',
  gemini: 'none',
  codex: 'none',
  cursor: 'none'
}
const DATA_DIR = `${HOME}/Library/Application Support/Skribly`
const USER = { name: castPerson('anna').name, email: castPerson('anna').email }
const castName = (key: CastPersonKey): string => castPerson(key).name

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function tick(min = 50, max = 220): Promise<void> {
  return delay(min + Math.random() * (max - min))
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function iso(msAgo = 0): string {
  return new Date(Date.now() - msAgo).toISOString()
}

let counter = 0
function uid(prefix = ''): string {
  counter++
  return `${prefix}${Date.now().toString(36).slice(-4)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

function basename(p: string): string {
  return (
    p
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() || p
  )
}

const tilde = (p: string): string => p.replace(HOME, '~')

function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hex(rand: () => number = Math.random, length = 40): string {
  let out = ''
  for (let i = 0; i < length; i++) out += Math.floor(rand() * 16).toString(16)
  return out
}

const sessionId = (): string =>
  `${hex(Math.random, 8)}-${hex(Math.random, 4)}-4${hex(Math.random, 3)}-a${hex(Math.random, 3)}-${hex(Math.random, 12)}`

function safeKey(key: string): string {
  return (
    key
      .replace(/[^\w.-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'zadanie'
  )
}

function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .split('-')
    .slice(0, 6)
    .join('-')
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
  html: 'html',
  vue: 'html',
  py: 'python',
  php: 'php',
  sql: 'sql',
  yml: 'yaml',
  yaml: 'yaml',
  xml: 'xml',
  svg: 'xml',
  sh: 'shell',
  toml: 'ini',
  ini: 'ini',
  txt: 'plaintext'
}

function languageOf(file: string): string {
  const base = basename(file).toLowerCase()
  if (base === 'dockerfile') return 'dockerfile'
  if (base.endsWith('.blade.php')) return 'html'
  return LANGS[base.split('.').pop() || ''] || 'plaintext'
}

const DEFAULT_SETTINGS: Settings = {
  language: 'pl',
  theme: 'system',
  customThemes: false,
  lightTheme: 'builtin:skribly-light',
  darkTheme: 'builtin:skribly-dark',
  fontSize: 13,
  editor: 'vscode',
  notifications: true,
  quiet: { sound: false, mutedAgents: [], mutedProjects: [] },
  tourDone: false,
  skillsRepoUrl: 'https://github.com/skribly/agent-skills.git',
  shareBrowserWithAgents: false,
  cdpPort: 9333,
  defaultAgent: 'claude',
  autoUpdate: true,
  autoUpdateAgents: false,
  updateChannel: 'stable',
  networkOff: false,
  maskPrivate: false,
  historyConsent: { claude: true, codex: true, copilot: true },
  historyTranscript: false,
  trackerWatch: true,
  systemCertificates: true,
  restoreSessions: true,
  keepSessions: false,
  settleAfterDays: 0,
  remindAfterDays: 3,
  settleMerged: false,
  worktreesDir: `${HOME}/Projekty/.worktrees`,
  machines: [{ id: 'm1', label: 'serwer-ci', host: 'deploy@ci.example.com' }],
  controlApi: true,
  customAgents: [],
  docker: { enabled: true, notifyOn: ['crash', 'oom', 'unhealthy', 'restart-loop'] },
  agentGuard: {
    enabled: true,
    agents: ['claude'],
    groups: { claude: ['read', 'edit', 'git'], codex: [], opencode: [] }
  },
  accessibility: DEFAULT_ACCESSIBILITY,
  stageModels: {
    claude: {
      mode: 'size',
      small: { model: 'haiku', effort: 'low' },
      medium: { model: 'sonnet', effort: 'medium' },
      large: { model: 'opus', effort: 'high' }
    },
    codex: { mode: 'always', always: { model: 'gpt-5-codex' } }
  },
  startQueueLimit: 2,
  compactAt: DEFAULT_COMPACT_AT,
  autoCompact: false,
  keepAwake: false,
  concurrencyPools: [],
  cost: DEFAULT_COST,
  experimental: DEFAULT_EXPERIMENTAL,
  prompts: DEFAULT_PROMPTS,
  ...DEFAULT_PREFERENCES
}

const SETTINGS_KEY = 'skribly.demo.settings'
const LAYOUT_KEY = 'skribly.demo.layout'

function readStored<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : undefined
  } catch {
    return undefined
  }
}

function writeStored(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {}
}

let settings: Settings = { ...DEFAULT_SETTINGS, ...readStored<Partial<Settings>>(SETTINGS_KEY) }
let remoteView: RemoteInfo = { running: false, control: false, urls: [] }
let guestShares: GuestShareInfo = { shares: [], proposals: [] }
settings = migrateSettings(settings) ?? settings
settings.accessibility = normalizeAccessibility(settings.accessibility)
settings.cost = normalizeCost(settings.cost)
settings.prompts = normalizePrompts(settings.prompts)
settings = { ...settings, ...normalizePreferences(settings) }
const urlLang = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('lang') : null
if (urlLang && isLangCode(urlLang)) settings = { ...settings, language: urlLang }
const demoPolish = settings.language !== 'en'
const inDemoLanguage = (pl: string, en: string): string => (demoPolish ? pl : en)
const projectName = (key: CastProjectKey): string => castText(castProject(key).name, demoPolish)
const labelNames = (keys: CastLabelKey[]): string[] => keys.map((k) => castText(castLabel(k).name, demoPolish))
const DEMO_TASK_LABELS: Record<string, CastLabelKey[]> = {
  'WEB-142': ['feature'],
  'WEB-150': ['accessibility', 'urgent'],
  'WEB-147': ['design', 'accessibility'],
  'WEB-139': ['bug'],
  'WEB-151': ['feature'],
  '2047': ['feature'],
  '2051': ['urgent'],
  '2039': ['feature', 'docs']
}
const castLabels = (trackerId: string, keys: string[]): ProjectLabels => ({
  defs: CAST_LABELS.map((l) => ({ id: l.key, name: castText(l.name, demoPolish), color: l.tone })),
  items: Object.fromEntries(keys.map((key) => [taskItemKey(trackerId, key), DEMO_TASK_LABELS[key]]))
})
let layout: unknown = readStored<unknown>(LAYOUT_KEY) ?? null
const demoFlags =
  typeof location !== 'undefined' ? (new URLSearchParams(location.search).get('demo') ?? '').split(',') : []
const demoHas = (flag: string): boolean => demoFlags.includes(flag)

type Stack = 'js' | 'py' | 'php'

const COLORS = ['#2563EB', '#059669', '#B45309', '#9333EA', '#DC2626', '#0891B2', '#CA8A04', '#DB2777']

let projects: Project[] = [
  {
    id: 'demo-web',
    name: 'transit-board',
    path: `${HOME}/Projekty/transit-board`,
    color: '#2563EB',
    addedAt: iso(62 * DAY),
    pinned: true,
    config: {
      baseBranch: 'main',
      branchTemplate: 'feature/{key}-{slug}',
      commitTemplate: '{type}({scope}): {subject}',
      commitLanguage: 'pl',
      devUrl: 'http://localhost:5173',
      checks: ['npm run lint', 'npm run typecheck', 'npm run test'],
      trackerId: 'trk-jira',
      trackerProject: 'WEB',
      labels: castLabels('trk-jira', ['WEB-142', 'WEB-150', 'WEB-147', 'WEB-139', 'WEB-151'])
    }
  },
  {
    id: 'demo-api',
    name: 'api-django',
    path: `${HOME}/Projekty/api-django`,
    color: '#059669',
    addedAt: iso(48 * DAY),
    config: {
      baseBranch: 'develop',
      branchTemplate: 'feature/{key}-{slug}',
      commitTemplate: '#{key} - {subject}',
      commitLanguage: 'pl',
      devUrl: 'http://localhost:8000/api/',
      checks: ['ruff check .', 'python manage.py test'],
      trackerId: 'trk-redmine',
      trackerProject: castProject('mobile-app').slug,
      labels: castLabels('trk-redmine', ['2047', '2051', '2039'])
    }
  },
  {
    id: 'demo-notes',
    name: 'notes-api',
    path: `${HOME}/Projekty/notes-api`,
    color: '#B45309',
    addedAt: iso(30 * DAY),
    config: {
      baseBranch: 'main',
      branchTemplate: '{key}-{slug}',
      commitTemplate: '[{key}] {subject}',
      commitLanguage: 'pl',
      devUrl: 'http://notes-api.test',
      checks: ['./vendor/bin/pint --test', 'php artisan test']
    }
  }
]

const STACK: Record<string, Stack> = { 'demo-web': 'js', 'demo-api': 'py', 'demo-notes': 'php' }
const stackOf = (projectId?: string): Stack => (projectId && STACK[projectId]) || 'js'

const EXTRA_PROJECTS = ['panel-admin', 'aplikacja-mobilna', 'landing-astro', 'bot-powiadomien']

function findProject(id?: string): Project | undefined {
  return id ? projects.find((p) => p.id === id) : undefined
}

function getProject(id: string): Project {
  const project = findProject(id)
  if (!project) throw new Error('Nie ma takiego projektu.')
  return project
}

function detectConfig(project: Project): ProjectConfig {
  const stack = stackOf(project.id)
  if (stack === 'py')
    return {
      commitLanguage: 'auto',
      baseBranch: 'develop',
      checks: ['python manage.py test'],
      branchTemplate: 'feature/{key}-{slug}'
    }
  if (stack === 'php')
    return {
      commitLanguage: 'auto',
      baseBranch: 'main',
      checks: ['composer test'],
      branchTemplate: 'feature/{key}-{slug}'
    }
  return {
    commitLanguage: 'auto',
    baseBranch: 'main',
    checks: ['npm run lint', 'npm run typecheck', 'npm run test'],
    devUrl: 'http://localhost:5173',
    branchTemplate: 'feature/{key}-{slug}'
  }
}

const AGENTS: AgentInfo[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    vendor: 'Anthropic',
    command: 'claude',
    installed: true,
    version: '2.3.8 (Claude Code)',
    path: `${HOME}/.local/bin/claude`,
    install: 'npm install -g @anthropic-ai/claude-code',
    docs: 'https://docs.claude.com/en/docs/claude-code/overview',
    color: '#D97757',
    headless: true
  },
  {
    id: 'codex',
    name: 'Codex CLI',
    vendor: 'OpenAI',
    command: 'codex',
    installed: true,
    version: '0.78.0',
    path: '/opt/homebrew/bin/codex',
    install: 'npm install -g @openai/codex',
    docs: 'https://developers.openai.com/codex/cli',
    color: '#10A37F',
    headless: true
  },
  {
    id: 'cursor',
    name: 'Cursor Agent',
    vendor: 'Anysphere',
    command: 'cursor-agent',
    installed: true,
    version: '2026.10.14-a91c3e2',
    path: `${HOME}/.local/bin/cursor-agent`,
    install: 'curl https://cursor.com/install -fsS | bash',
    docs: 'https://docs.cursor.com/en/cli/overview',
    color: '#7C8CF8',
    headless: true
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    vendor: 'Google',
    command: 'gemini',
    installed: true,
    version: '0.21.1',
    path: '/opt/homebrew/bin/gemini',
    install: 'npm install -g @google/gemini-cli',
    docs: 'https://github.com/google-gemini/gemini-cli',
    color: '#4C8DF6',
    headless: true
  },
  {
    id: 'droid',
    name: 'Droid',
    vendor: 'Factory',
    command: 'droid',
    installed: true,
    version: '0.24.1',
    path: `${HOME}/.local/bin/droid`,
    install: 'curl -fsSL https://app.factory.ai/cli | sh',
    docs: 'https://docs.factory.ai/cli/getting-started/overview',
    color: '#F97316',
    headless: true
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    vendor: 'SST',
    command: 'opencode',
    installed: false,
    install: 'npm install -g opencode-ai',
    docs: 'https://opencode.ai/docs',
    color: '#F5B653',
    headless: true
  },
  {
    id: 'copilot',
    name: 'Copilot CLI',
    vendor: 'GitHub',
    command: 'copilot',
    installed: false,
    install: 'npm install -g @github/copilot',
    docs: 'https://docs.github.com/copilot/how-tos/use-copilot-agents/use-copilot-cli',
    color: '#8B5CF6',
    headless: true
  },
  {
    id: 'amp',
    name: 'Amp',
    vendor: 'Sourcegraph',
    command: 'amp',
    installed: false,
    install: 'npm install -g @sourcegraph/amp',
    docs: 'https://ampcode.com/manual',
    color: '#E5484D',
    headless: true
  },
  {
    id: 'qwen',
    name: 'Qwen Code',
    vendor: 'Alibaba',
    command: 'qwen',
    installed: false,
    install: 'npm install -g @qwen-code/qwen-code',
    docs: 'https://github.com/QwenLM/qwen-code',
    color: '#615CED',
    headless: true
  },
  {
    id: 'goose',
    name: 'Goose',
    vendor: 'Block',
    command: 'goose',
    installed: false,
    install: 'curl -fsSL https://github.com/block/goose/releases/download/stable/download_cli.sh | bash',
    docs: 'https://block.github.io/goose/',
    color: '#A3A3A3',
    headless: true
  },
  {
    id: 'crush',
    name: 'Crush',
    vendor: 'Charm',
    command: 'crush',
    installed: false,
    install: 'brew install charmbracelet/tap/crush',
    docs: 'https://github.com/charmbracelet/crush',
    color: '#EC4899',
    headless: true
  },
  {
    id: 'kimi',
    name: 'Kimi CLI',
    vendor: 'Moonshot AI',
    command: 'kimi',
    installed: false,
    install: 'uv tool install --python 3.13 kimi-cli',
    docs: 'https://github.com/MoonshotAI/kimi-cli',
    color: '#3B82F6',
    headless: true
  },
  {
    id: 'aider',
    name: 'Aider',
    vendor: 'Aider',
    command: 'aider',
    installed: false,
    install: 'python -m pip install aider-install && aider-install',
    docs: 'https://aider.chat/docs/',
    color: '#14B8A6',
    headless: true
  },
  {
    id: 'grok',
    name: 'Grok Build',
    vendor: 'xAI',
    command: 'grok',
    installed: false,
    install: 'curl -fsSL https://x.ai/cli/unified/install.sh | bash',
    docs: 'https://docs.grok.com/build/overview',
    color: '#94A3B8',
    headless: true
  },
  {
    id: 'antigravity',
    name: 'Antigravity CLI',
    vendor: 'Google',
    command: 'agy',
    installed: false,
    install: 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    docs: 'https://antigravity.google/docs/cli/overview',
    color: '#34A853',
    headless: true
  }
]

const agentInfo = (id: SessionKind): AgentInfo | undefined => AGENTS.find((a) => a.id === id)
const agentName = (kind: SessionKind): string => (kind === 'shell' ? 'Terminal' : agentInfo(kind)?.name || kind)

const ESC = String.fromCharCode(0x1b)
const CSI = `${ESC}[`
const paint = (code: string, text: string): string => `${CSI}${code}m${text}${CSI}0m`
const bold = (t: string): string => paint('1', t)
const red = (t: string): string => paint('31', t)
const green = (t: string): string => paint('32', t)
const yellow = (t: string): string => paint('33', t)
const blue = (t: string): string => paint('34', t)
const cyan = (t: string): string => paint('36', t)
const gray = (t: string): string => paint('90', t)
const orange = (t: string): string => paint('38;5;173', t)
const sky = (t: string): string => paint('38;5;75', t)
const lilac = (t: string): string => paint('38;5;147', t)
const amber = (t: string): string => paint('38;5;208', t)

const ANSI = new RegExp(`${ESC}\\[[0-9;?]*[A-Za-z]`, 'g')
const visible = (s: string): number => s.replace(ANSI, '').length
const indent = (text: string, pad: string): string => text.split('\n').join(`\n${pad}`)
const clip = (s: string, n: number): string => (s.length > n && !s.includes('\x1b') ? `${s.slice(0, n - 1)}…` : s)

function boxed(lines: string[], minWidth: number, color: (t: string) => string): string {
  const width = Math.max(minWidth, ...lines.map((l) => visible(l) + 4))
  const inner = width - 4
  return [
    color(`╭${'─'.repeat(width - 2)}╮`),
    ...lines.map((l) => `${color('│')} ${l}${' '.repeat(Math.max(0, inner - visible(l)))} ${color('│')}`),
    color(`╰${'─'.repeat(width - 2)}╯`)
  ].join('\n')
}

interface EditAct {
  k: 'edit'
  file: string
  at: number
  del: string[]
  add: string[]
  before?: string[]
  after?: string[]
  create?: boolean
}

type Act =
  | { k: 'say'; text: string }
  | { k: 'read'; file: string; lines: number }
  | { k: 'search'; pattern: string; path: string; found: number }
  | EditAct
  | { k: 'bash'; cmd: string; out: string[]; approve?: boolean }
  | { k: 'todo'; items: Array<[string, boolean]> }

interface Scenario {
  acts: Act[]
  ask: string
}

const num = (n: number) => gray(String(n).padStart(4))

function diffRows(a: EditAct, pad: string, max = 96): string[] {
  const rows: string[] = []
  let n = a.at - (a.before?.length ?? 0)
  for (const line of a.before ?? []) rows.push(`${pad}${num(n++)}   ${clip(line, max)}`)
  a.del.forEach((line, i) => rows.push(`${pad}${num(n + i)} ${red(`- ${clip(line, max)}`)}`))
  a.add.forEach((line, i) => rows.push(`${pad}${num(n + i)} ${green(`+ ${clip(line, max)}`)}`))
  n += a.add.length
  for (const line of a.after ?? []) rows.push(`${pad}${num(n++)}   ${clip(line, max)}`)
  return rows
}

function preview(a: EditAct, pad: string, max = 96): string[] {
  const shown = a.add.slice(0, 8).map((line, i) => `${pad}${gray(String(i + 1).padStart(4))} ${clip(line, max)}`)
  if (a.add.length > 8) shown.push(`${pad}${gray(`… +${a.add.length - 8} lines`)}`)
  return shown
}

interface Renderer {
  banner: (info: TerminalInfo) => string
  user: (text: string) => string
  act: (a: Act) => string
  prompt: (info: TerminalInfo) => string
  submit: (text: string) => string
  spinner?: (seconds: number, frame: number) => string
  approval: (cmd: string) => { text: string; rows: number }
  answered: (ok: boolean, rows: number, cmd: string) => string
}

const SPIN_CLAUDE = ['✻', '✳', '✢', '·', '✢', '✳']
const SPIN_DOTS = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

const CLAUDE: Renderer = {
  banner: (info) =>
    boxed(
      [
        `${orange('✻')} Welcome to ${bold('Claude Code')}!`,
        '',
        gray('  /help for help, /status for your current setup'),
        '',
        gray(`  cwd: ${tilde(info.cwd)}`)
      ],
      58,
      orange
    ),
  user: (text) => gray(`> ${indent(text, '  ')}`),
  act: (a) => {
    const dot = green('●')
    switch (a.k) {
      case 'say':
        return `● ${indent(a.text, '  ')}`
      case 'read':
        return `${dot} ${bold('Read')}(${a.file})\n  ⎿  Read ${bold(String(a.lines))} lines ${gray('(ctrl+o to expand)')}`
      case 'search':
        return `${dot} ${bold('Search')}(pattern: "${a.pattern}", path: "${a.path}")\n  ⎿  Found ${bold(String(a.found))} files ${gray('(ctrl+o to expand)')}`
      case 'edit':
        return a.create
          ? `${dot} ${bold('Write')}(${a.file})\n  ⎿  Wrote ${bold(String(a.add.length))} lines to ${bold(a.file)}\n${preview(a, '     ').join('\n')}`
          : `${dot} ${bold('Update')}(${a.file})\n  ⎿  Updated ${bold(a.file)} with ${bold(String(a.add.length))} ${a.add.length === 1 ? 'addition' : 'additions'} and ${bold(String(a.del.length))} ${a.del.length === 1 ? 'removal' : 'removals'}\n${diffRows(a, '     ').join('\n')}`
      case 'bash':
        return `${dot} ${bold('Bash')}(${a.cmd})\n  ⎿  ${a.out.join('\n     ')}`
      case 'todo':
        return `${dot} ${bold('Update Todos')}\n  ⎿  ${a.items.map(([t, done]) => (done ? gray(`☒ ${t}`) : `☐ ${t}`)).join('\n     ')}`
    }
  },
  prompt: () => `\n${boxed(['> '], 58, gray)}\n  ${gray('? for shortcuts')}${CSI}2A\r${CSI}4C`,
  submit: (text) => `\r${CSI}1A${CSI}J${gray(`> ${text}`)}\n`,
  spinner: (s, f) =>
    `${orange(SPIN_CLAUDE[f % SPIN_CLAUDE.length])} ${orange('Cogitating…')} ${gray(`(${s}s · esc to interrupt)`)}`,
  approval: (cmd) => {
    const lines = [
      bold('Bash command'),
      '',
      `  ${cmd}`,
      gray('  Uruchomienie testów, których dotyczy zmiana'),
      '',
      'Do you want to proceed?',
      `${orange('❯')} ${orange('1. Yes')}`,
      `  2. Yes, and don't ask again for ${bold(cmd.split(' ').slice(0, 2).join(' '))} commands`,
      `  3. No, and tell Claude what to do differently ${gray('(esc)')}`
    ]
    return { text: boxed(lines, 76, orange), rows: lines.length + 2 }
  },
  answered: (ok, rows) =>
    `\r${CSI}${rows - 1}A${CSI}J${ok ? '' : `${red('●')} ${gray('No (tell Claude what to do differently)')}\n`}`
}

const CODEX: Renderer = {
  banner: (info) =>
    `${boxed([`${bold('>_ OpenAI Codex')} ${gray('(v0.78.0)')}`, '', `${gray('model:')}     gpt-5-codex high   ${cyan('/model')} ${gray('to change')}`, `${gray('directory:')} ${tilde(info.cwd)}`], 60, gray)}\n\n` +
    `  ${gray('To get started, describe a task or try one of these commands:')}\n\n` +
    `  ${bold('/init')} ${gray('- create an AGENTS.md file with instructions for Codex')}\n` +
    `  ${bold('/status')} ${gray('- show current session configuration')}\n` +
    `  ${bold('/approvals')} ${gray('- choose what Codex can do without approval')}\n` +
    `  ${bold('/model')} ${gray('- choose what model and reasoning effort to use')}`,
  user: (text) => `${bold('›')} ${indent(text, '  ')}`,
  act: (a) => {
    const dot = green('•')
    switch (a.k) {
      case 'say':
        return `• ${indent(a.text, '  ')}`
      case 'read':
        return `${dot} ${bold('Explored')}\n  ${gray('└')} Read ${a.file}`
      case 'search':
        return `${dot} ${bold('Explored')}\n  ${gray('└')} Search ${a.pattern} in ${a.path}`
      case 'edit':
        return a.create
          ? `${dot} ${bold('Added')} ${a.file} ${gray('(')}${green(`+${a.add.length}`)} ${red('-0')}${gray(')')}\n${preview(a, '    ').join('\n')}`
          : `${dot} ${bold('Edited')} ${a.file} ${gray('(')}${green(`+${a.add.length}`)} ${red(`-${a.del.length}`)}${gray(')')}\n${diffRows(a, '    ').join('\n')}`
      case 'bash':
        return `${dot} ${bold('Ran')} ${a.cmd}\n  ${gray('└')} ${a.out.join('\n    ')}`
      case 'todo':
        return `${dot} ${bold('Updated Plan')}\n  ${gray('└')} ${a.items.map(([t, done]) => (done ? `${green('✔')} ${gray(t)}` : `□ ${t}`)).join('\n    ')}`
    }
  },
  prompt: () => `\n${bold('›')} `,
  submit: () => '\n',
  spinner: (s, f) => `${f % 2 ? '•' : '◦'} ${bold('Working')} ${gray(`(${s}s • esc to interrupt)`)}`,
  approval: (cmd) => {
    const lines = [
      `  ${bold('Would you like to run the following command?')}`,
      '',
      `  ${gray('Reason: the test run needs the database of the test environment')}`,
      '',
      `  ${gray('$')} ${cmd}`,
      '',
      `${cyan('›')} ${cyan('1. Yes, proceed')} ${gray('(y)')}`,
      `  2. Yes, and don't ask again for commands that start with \`${cmd.split(' ').slice(0, 3).join(' ')}\` ${gray('(p)')}`,
      `  3. No, and tell Codex what to do differently ${gray('(esc)')}`,
      '',
      `  ${gray('Press enter to confirm or esc to cancel')}`
    ]
    return { text: lines.join('\n'), rows: lines.length }
  },
  answered: (ok, _rows, cmd) =>
    ok
      ? `y\n\n${green('✔')} You approved codex to run ${bold(cmd)} this time\n`
      : `n\n\n${red('✗')} You did not approve codex to run ${bold(cmd)}\n`
}

const GEMINI_LOGO = [
  ' ██████  ███████ ███    ███ ██ ███    ██ ██',
  '██       ██      ████  ████ ██ ████   ██ ██',
  '██   ███ █████   ██ ████ ██ ██ ██ ██  ██ ██',
  '██    ██ ██      ██  ██  ██ ██ ██  ██ ██ ██',
  ' ██████  ███████ ██      ██ ██ ██   ████ ██'
]
const GEMINI_SHADES = ['38;5;75', '38;5;69', '38;5;105', '38;5;141', '38;5;177']
const gbox = (lines: string[]): string => boxed(lines, 86, gray)

const GEMINI: Renderer = {
  banner: () =>
    `${GEMINI_LOGO.map((l, i) => paint(GEMINI_SHADES[i], l)).join('\n')}\n\n` +
    'Tips for getting started:\n1. Ask questions, edit files, or run commands.\n2. Be specific for the best results.\n' +
    `3. Create ${bold('GEMINI.md')} files to customize your interactions with Gemini.\n4. ${bold('/help')} for more information.`,
  user: (text) => `${gray('>')} ${indent(text, '  ')}`,
  act: (a) => {
    const ok = green('✓')
    switch (a.k) {
      case 'say':
        return `${sky('✦')} ${indent(a.text, '  ')}`
      case 'read':
        return gbox([`${ok}  ${bold('ReadFile')} ${a.file}`])
      case 'search':
        return gbox([
          `${ok}  ${bold('SearchText')} '${a.pattern}' within ${a.path}`,
          '',
          gray(`   Found ${a.found} matches`)
        ])
      case 'edit':
        return gbox([
          `${ok}  ${bold(a.create ? 'WriteFile' : 'Edit')} ${a.file}`,
          '',
          ...(a.create ? preview(a, ' ', 70) : diffRows(a, ' ', 70))
        ])
      case 'bash':
        return gbox([`${ok}  ${bold('Shell')} ${a.cmd}`, '', ...a.out.map((l) => `   ${clip(l, 76)}`)])
      case 'todo':
        return `${sky('✦')} Plan:\n${a.items.map(([t, done]) => `  ${done ? green('●') : gray('○')} ${t}`).join('\n')}`
    }
  },
  prompt: (info) =>
    `\n${gray(`${tilde(info.cwd)}${info.worktree ? ` (${info.worktree}*)` : ''}`)}   ${gray('no sandbox')}   ${gray('gemini-2.5-pro (96% context left)')}\n${sky('>')} `,
  submit: () => '\n',
  spinner: (s, f) =>
    `${sky(SPIN_DOTS[f % SPIN_DOTS.length])} ${sky('Weighing the edge cases…')} ${gray(`(esc to cancel, ${s}s)`)}`,
  approval: (cmd) => {
    const lines = [
      `${yellow('?')}  ${bold('Shell')} ${cmd}`,
      '',
      'Allow execution?',
      '',
      `${sky('●')} 1. Yes, allow once`,
      '  2. Yes, allow always …',
      `  3. No (esc)`
    ]
    return { text: gbox(lines), rows: lines.length + 2 }
  },
  answered: (ok, rows) => `\r${CSI}${rows - 1}A${CSI}J${ok ? '' : `${red('✕')} Anulowano polecenie.\n`}`
}

function simpleRenderer(kind: SessionKind, color: (t: string) => string, mark: string): Renderer {
  return {
    banner: (info) =>
      `${color(mark)} ${bold(agentName(kind))} ${gray(`· ${kind === 'shell' ? '' : agentInfo(kind)?.version || ''}`)}\n${gray(`${tilde(info.cwd)}${info.worktree ? ` · ${info.worktree}` : ''}`)}`,
    user: (text) => `${color('›')} ${indent(text, '  ')}`,
    act: (a) => {
      switch (a.k) {
        case 'say':
          return `  ${indent(a.text, '  ')}`
        case 'read':
          return `${gray(mark)} Read ${a.file} ${gray(`${a.lines} lines`)}`
        case 'search':
          return `${gray(mark)} Grepped ${bold(a.pattern)} in ${a.path} ${gray(`${a.found} files`)}`
        case 'edit':
          return `${gray(mark)} ${a.create ? 'Created' : 'Edited'} ${a.file} ${green(`+${a.add.length}`)} ${red(`-${a.del.length}`)}\n${(a.create ? preview(a, '  ') : diffRows(a, '  ')).join('\n')}`
        case 'bash':
          return `${gray('$')} ${a.cmd}\n${a.out.map((l) => `  ${l}`).join('\n')}`
        case 'todo':
          return `${gray(mark)} To-dos\n${a.items.map(([t, done]) => `  ${done ? green('■') : gray('□')} ${t}`).join('\n')}`
      }
    },
    prompt: () => `\n${color('→')} `,
    submit: () => '\n',
    spinner: (s, f) => `${color(f % 2 ? '⬢' : '⬡')} Generating… ${gray(`${s}s`)}`,
    approval: (cmd) => ({ text: `${yellow('?')} Run ${bold(cmd)}? ${gray('[y/N]')} `, rows: 1 }),
    answered: (ok) => (ok ? `y\n${green('✓')} approved\n` : `n\n${red('✗')} skipped\n`)
  }
}

const CURSOR = simpleRenderer('cursor', lilac, '⬢')
const DROID = simpleRenderer('droid', amber, '◆')

function shellPrompt(info: TerminalInfo): string {
  const r = findProject(info.projectId) && info.projectId ? repoOf(info.projectId) : undefined
  const branch = info.worktree || r?.status.branch
  const dirty = Boolean(r?.status.files.length) && !info.worktree
  const head = `${green('➜')}  ${bold(cyan(basename(info.cwd)))}`
  if (!branch) return `${head} `
  return `${head} ${bold(blue('git:('))}${bold(red(branch))}${bold(blue(')'))}${dirty ? ` ${bold(yellow('✗'))}` : ''} `
}

const SHELL: Renderer = {
  banner: () => gray(`Last login: ${new Date(Date.now() - 3 * HOUR).toDateString()} on ttys004`),
  user: (text) => text,
  act: () => '',
  prompt: (info) => shellPrompt(info),
  submit: () => '\n',
  approval: () => ({ text: '', rows: 0 }),
  answered: () => ''
}

function renderer(kind: SessionKind): Renderer {
  if (kind === 'claude') return CLAUDE
  if (kind === 'codex') return CODEX
  if (kind === 'gemini') return GEMINI
  if (kind === 'cursor') return CURSOR
  if (kind === 'droid') return DROID
  if (kind === 'shell') return SHELL
  return simpleRenderer(kind, (t) => paint('38;5;180', t), '◇')
}

interface Beat {
  wait: number
  text: string
  gate?: string
}

interface Sim {
  info: TerminalInfo
  buffer: string
  line: string
  busy: boolean
  run: number
  queue: string[]
  gate?: { rows: number; cmd: string; resolve: (ok: boolean) => void }
}

const sims = new Map<string, Sim>()
const mockAcp = new Map<string, AcpTranscript>()
const BUFFER_LIMIT = 400_000
const WAIT: Record<Act['k'], number> = { say: 1100, read: 650, search: 800, edit: 1500, bash: 2300, todo: 700 }

function write(sim: Sim, text: string): void {
  if (!text) return
  const data = text.replace(/\r?\n/g, '\r\n')
  sim.buffer = (sim.buffer + data).slice(-BUFFER_LIMIT)
  emitLocal('term:data', { id: sim.info.id, data })
}

const marks: AttentionMarks = {}
let parks: SessionParks = {}
const usedAt = new Map<string, number>()
let archivedSims: ArchivedTerminal[] = []
let sessionWindowIds: string[] = []

const demoAway = new Set<string>()

function demoPipelineWarnings(): SessionWarnings {
  const working = [...liveRuns.values()].flatMap((run) => {
    const pipeline = pipelines.find((p) => p.id === run.pipelineId)
    const steps = (pipeline?.steps ?? []).filter(
      (step) => step.allowEdits && run.steps.some((s) => s.stepId === step.id && s.status === 'running')
    )
    return steps.map((step) => ({ id: pipelineWorkId(run.id, step.id), title: `${step.role} (${pipeline?.name})` }))
  })
  if (working.length < 2) return {}
  return Object.fromEntries(
    working
      .filter(({ id }) => !demoAway.has(`conflict:${id}`))
      .map(({ id, title }) => [
        id,
        {
          title,
          conflict: { files: ['src/lib/dates.ts'], sessions: working.map((w) => w.id).filter((other) => other !== id) }
        }
      ])
  )
}

function demoWarnings(): SessionWarnings {
  const steps = demoPipelineWarnings()
  const [first, second] = [...sims.values()].map((sim) => sim.info).filter((info) => info.agent && !info.hidden)
  if (localStorage.getItem('skribly.demo.warnings') !== 'on' || !first || !second) return steps
  const files = ['src/board/filters.ts', 'src/board/index.ts', 'src/lib/dates.ts', 'test/board.test.ts']
  const part = (id: string, other: string, retry?: SessionWarning['retry']): SessionWarning => ({
    ...(demoAway.has(`conflict:${id}`) ? {} : { conflict: { files, sessions: [other] } }),
    ...(retry && !demoAway.has(`retry:${id}`) ? { retry } : {})
  })
  const all = {
    [first.id]: part(first.id, second.id, { command: 'npm test -- board', times: 3 }),
    [second.id]: part(second.id, first.id)
  }
  const told = Object.fromEntries(Object.entries(all).filter(([, warning]) => warning.conflict ?? warning.retry))
  return { ...told, ...steps }
}

function setMark(id: string, mark: AttentionMark | undefined): void {
  if (mark) marks[id] = mark
  else delete marks[id]
  emitLocal('attention:update', snapshotOf(marks))
}

function markUsed(id: string): void {
  usedAt.set(id, Date.now())
  emitLocal('session:activity', { id, at: Date.now() })
}

function track(sim: Sim, status: TerminalStatus): void {
  if (sim.info.kind === 'shell') return
  const prev = marks[sim.info.id]
  const line = meaningLine(screenLines(sim.buffer).slice(-30), status === 'blocked' ? 'blocked' : undefined)
  const next = nextMark(prev, { status, exitCode: sim.info.exitCode, now: Date.now(), line })
  if (next !== prev) setMark(sim.info.id, next)
}

let demoDay = emptyDay('')
const demoPanes = new Map<string, PaneRun>()
const demoChats = new Set<string>()

function markDemoDay(id: string, mark: HarnessMark | undefined): void {
  if (mark) demoDay = markDay(demoDay, localDay(Date.now()), id, mark)
  emitLocal('harness:changed', {})
}

function setStatus(sim: Sim, status: TerminalStatus): void {
  if (sim.info.status === status) return
  if (sim.info.kind !== 'shell') {
    const before = demoPanes.get(sim.info.id)
    demoPanes.set(sim.info.id, nextPaneRun(before, status, Date.now()))
    markDemoDay(sim.info.id, paneMark(before, { status, exitCode: sim.info.exitCode }, Date.now()))
  }
  sim.info.status = status
  if (!demoHas('left') && (status === 'working' || status === 'blocked')) markUsed(sim.info.id)
  if (status === 'blocked') {
    const approval = parseApproval(screenLines(sim.buffer).slice(-40), sim.info.agent)
    if (approval) sim.info.approval = approval
  } else delete sim.info.approval
  track(sim, status)
  if (status === 'blocked' || status === 'done') {
    sim.info.seen = false
    emitLocal('term:status', clone(sim.info))
    emitLocal('term:attention', { id: sim.info.id, status })
    return
  }
  if (status === 'working' || status === 'idle') sim.info.seen = true
  emitLocal('term:status', clone(sim.info))
}

function createSim(opts: TerminalCreate, startedAgo = 0): Sim {
  const project = findProject(opts.projectId)
  let cwd = opts.cwd || project?.path || HOME
  if (opts.worktree && project) {
    const tree = worktreesOf(project).find((w) => w.branch === opts.worktree)
    if (tree) cwd = tree.path
  }
  const machine = settings.machines.find((m) => m.id === opts.machine)
  const info: TerminalInfo = {
    id: opts.id || uid('t-'),
    kind: opts.kind,
    title: opts.title || (opts.kind === 'shell' ? (machine ? machine.label : basename(cwd)) : agentName(opts.kind)),
    cwd,
    projectId: opts.projectId,
    taskKey: opts.taskKey,
    status: 'starting',
    startedAt: iso(startedAgo),
    agent: opts.kind === 'shell' || opts.kind.startsWith('custom:') ? undefined : (opts.kind as AgentId),
    agentSession: opts.kind === 'claude' || opts.kind === 'codex' ? opts.resume || sessionId() : undefined,
    name: opts.name,
    worktree: opts.worktree,
    machine: machine?.label,
    seen: true
  }
  const sim: Sim = { info, buffer: '', line: '', busy: false, run: 0, queue: [] }
  sims.set(info.id, sim)
  return sim
}

function getSim(id: string): Sim {
  const sim = sims.get(id)
  if (!sim) throw new Error('Terminal został zamknięty.')
  return sim
}

const current = (sim: Sim, token: number): boolean => sim.run === token && sims.has(sim.info.id)

function compile(r: Renderer, scenario: Scenario, info: TerminalInfo): Beat[] {
  const beats: Beat[] = scenario.acts.map((a) => ({
    wait: WAIT[a.k] + Math.random() * 500,
    text: `\n${r.act(a)}\n`,
    gate: a.k === 'bash' && a.approve ? a.cmd : undefined
  }))
  beats.push({ wait: 900, text: `\n${r.act({ k: 'say', text: scenario.ask })}\n` })
  beats.push({ wait: 150, text: r.prompt(info) })
  return beats
}

function askApproval(sim: Sim, cmd: string): Promise<boolean> {
  const r = renderer(sim.info.kind)
  const ask = r.approval(cmd)
  write(sim, ask.text)
  setStatus(sim, 'blocked')
  return new Promise((resolve) => {
    sim.gate = { rows: ask.rows, cmd, resolve }
  })
}

function answer(sim: Sim, ok: boolean): void {
  const gate = sim.gate
  if (!gate) return
  sim.gate = undefined
  write(sim, renderer(sim.info.kind).answered(ok, gate.rows, gate.cmd))
  setStatus(sim, 'working')
  gate.resolve(ok)
}

function endTurn(sim: Sim): void {
  sim.busy = false
  setStatus(sim, 'done')
  const next = sim.queue.shift()
  if (next) setTimeout(() => submit(sim, next), 300)
}

async function play(sim: Sim, beats: Beat[], slow = 1): Promise<void> {
  const token = ++sim.run
  const r = renderer(sim.info.kind)
  const started = Date.now()
  let frame = 0
  sim.busy = true
  setStatus(sim, 'working')
  const spin = async (spinner: NonNullable<typeof r.spinner>, wait: number): Promise<boolean> => {
    if (wait <= 0) return true
    if (!current(sim, token)) return false
    write(sim, `\r${CSI}2K${spinner(Math.round((Date.now() - started) / 1000), frame++)}`)
    const step = Math.min(wait, 400)
    await delay(step)
    return spin(spinner, wait - step)
  }
  const playBeat = async (index: number): Promise<void> => {
    if (index >= beats.length) {
      endTurn(sim)
      return
    }
    const beat = beats[index]
    const wait = beat.wait * slow
    if (r.spinner && wait >= 1200) {
      if (!(await spin(r.spinner, wait))) return
      if (!current(sim, token)) return
      write(sim, `\r${CSI}2K`)
    } else {
      await delay(wait)
    }
    if (!current(sim, token)) return
    if (beat.gate) {
      const ok = await askApproval(sim, beat.gate)
      if (!current(sim, token)) return
      if (!ok) {
        write(sim, r.prompt(sim.info))
        endTurn(sim)
        return
      }
    }
    write(sim, beat.text)
    await playBeat(index + 1)
  }
  await playBeat(0)
}

async function boot(sim: Sim, prompt?: string, resume?: string): Promise<void> {
  const r = renderer(sim.info.kind)
  await delay(350)
  if (!sims.has(sim.info.id)) return
  if (sim.info.kind === 'shell') {
    const remote = sim.info.machine
      ? `${gray(`ssh ${settings.machines.find((m) => m.label === sim.info.machine)?.host || sim.info.machine}`)}\n`
      : ''
    write(sim, `${r.banner(sim.info)}\n${remote}${r.prompt(sim.info)}`)
    setStatus(sim, 'idle')
    return
  }
  setStatus(sim, 'working')
  write(sim, `${r.banner(sim.info)}\n`)
  if (resume)
    write(sim, `\n${gray(`↻ Resumed session ${resume.slice(0, 8)}… — poprzednia rozmowa jest w kontekście`)}\n`)
  if (!prompt) {
    await delay(500)
    write(sim, r.prompt(sim.info))
    setStatus(sim, 'idle')
    return
  }
  await delay(600)
  write(sim, `\n${r.user(prompt)}\n`)
  void play(sim, compile(r, scenarioFor(sim, prompt), sim.info))
}

function submit(sim: Sim, text: string, typed = false): void {
  const r = renderer(sim.info.kind)
  if (!typed) write(sim, text)
  write(sim, r.submit(text))
  if (sim.info.kind === 'shell') {
    runShell(sim, text.trim())
    return
  }
  if (!text.trim()) {
    write(sim, r.prompt(sim.info))
    return
  }
  if (text.trim() === '/limit') {
    write(sim, `\n5-hour limit reached ∙ resets 3pm\n${r.prompt(sim.info)}`)
    sim.info.limit = { resets: '3pm', until: resetTime({ resets: '3pm' }, Date.now()) }
    emitLocal('term:status', clone(sim.info))
    return
  }
  if (text.trim() === '/message') {
    write(sim, r.prompt(sim.info))
    sim.info.messages = [...(sim.info.messages ?? []), ...demoMessages()]
    emitLocal('term:status', clone(sim.info))
    return
  }
  delete sim.info.limit
  void play(sim, compile(r, replyFor(sim, text), sim.info))
}

const demoMessages = (): PaneMessage[] => [
  {
    id: uid('m-'),
    author: 'Oliver Hughes',
    text: 'Take the darker green, #14532d.\nThe lighter one stays for the charts.',
    at: iso(0),
    state: 'waiting'
  },
  {
    id: uid('m-'),
    author: 'Emma Clarke',
    text: 'Please keep the old button until Friday.',
    at: iso(0),
    state: 'waiting'
  }
]

function interrupt(sim: Sim): void {
  if (sim.gate) {
    answer(sim, false)
    return
  }
  const r = renderer(sim.info.kind)
  if (sim.busy) {
    sim.run++
    sim.busy = false
    write(sim, `\r${CSI}2K\n${red('■')} ${gray('Interrupted by user')}\n${r.prompt(sim.info)}`)
    setStatus(sim, 'idle')
    return
  }
  if (sim.info.kind === 'shell') {
    write(sim, `^C\n${r.prompt(sim.info)}`)
    sim.line = ''
    return
  }
  if (sim.line) write(sim, '\b \b'.repeat(sim.line.length))
  sim.line = ''
}

function typeInto(sim: Sim, data: string): void {
  const clean = data.replace(new RegExp(`${ESC}\\[20[01]~`, 'g'), '')
  if (clean.includes('\x03') || (clean === '\x1b' && (sim.busy || sim.gate))) {
    interrupt(sim)
    return
  }
  if (sim.info.status === 'done') setStatus(sim, 'idle')
  if (sim.gate) {
    const key = clean.trim().toLowerCase()[0]
    const enterYes = sim.info.kind === 'claude' || sim.info.kind === 'gemini'
    if (key === 'y' || key === 't' || key === '1' || key === '2' || (enterYes && clean === '\r')) answer(sim, true)
    else if (key === 'n' || key === '3' || clean === '\r') answer(sim, false)
    return
  }
  if (sim.busy) return
  for (const ch of clean.replace(new RegExp(`${ESC}(\\[[0-9;?]*[ -/]*[@-~]|O.)`, 'g'), '')) {
    if (ch === '\r' || ch === '\n') {
      const line = sim.line
      sim.line = ''
      submit(sim, line, true)
      if (sim.busy) break
    } else if (ch === '\x7f' || ch === '\b') {
      if (sim.line) {
        sim.line = sim.line.slice(0, -1)
        write(sim, '\b \b')
      }
    } else if (ch >= ' ') {
      sim.line += ch
      write(sim, ch)
    }
  }
}

function broadcastTo(sim: Sim, text: string): void {
  if (sim.info.status === 'exited') return
  if (sim.gate) {
    answer(sim, /^(y|t|tak|yes|ok|1)\b/i.test(text.trim()))
    return
  }
  if (sim.busy) sim.queue.push(text)
  else submit(sim, text)
}

function kill(sim: Sim): void {
  sim.run++
  sim.gate?.resolve(false)
  sim.gate = undefined
  sim.info.exitCode = 0
  sim.info.status = 'exited'
  emitLocal('term:status', clone(sim.info))
  emitLocal('term:exit', { id: sim.info.id, exitCode: 0 })
  sims.delete(sim.info.id)
  if (marks[sim.info.id]) setMark(sim.info.id, undefined)
}

function screenLines(buffer: string): string[] {
  const lines: string[][] = [[]]
  let row = 0
  let col = 0
  const at = (r: number): string[] => {
    while (lines.length <= r) lines.push([])
    return lines[r]
  }
  for (let i = 0; i < buffer.length; i++) {
    const ch = buffer[i]
    if (ch === '\x1b') {
      const m = new RegExp(`^${ESC}\\[([0-9;?]*)([A-Za-z@])`).exec(buffer.slice(i, i + 24))
      if (!m) continue
      i += m[0].length - 1
      const n = Number(m[1]) || 1
      if (m[2] === 'A') row = Math.max(0, row - n)
      else if (m[2] === 'B') row += n
      else if (m[2] === 'C') col += n
      else if (m[2] === 'D') col = Math.max(0, col - n)
      else if (m[2] === 'G') col = n - 1
      else if (m[2] === 'K') {
        const line = at(row)
        line.length = m[1] === '2' ? 0 : Math.min(line.length, col)
      } else if (m[2] === 'J') {
        if (m[1] === '2') {
          lines.length = 0
          lines.push([])
          row = 0
          col = 0
        } else {
          const line = at(row)
          line.length = Math.min(line.length, col)
          lines.length = row + 1
        }
      }
      continue
    }
    if (ch === '\r') col = 0
    else if (ch === '\n') row++
    else if (ch === '\b') col = Math.max(0, col - 1)
    else if (ch >= ' ') {
      const line = at(row)
      while (line.length < col) line.push(' ')
      line[col++] = ch
    }
  }
  const text = lines.map((l) => l.join('').trimEnd())
  while (text.length > 1 && !text[text.length - 1]) text.pop()
  return text
}

const DETECTION: Partial<Record<SessionKind, Partial<Record<TerminalStatus, string>>>> = {
  claude: {
    working: 'claude/working: „esc to interrupt” pod ostatnią wiadomością',
    blocked: 'claude/blocked: „Do you want to proceed?” z listą wyborów',
    done: 'claude/ready: ramka wejścia „> ” bez wskaźnika pracy',
    idle: 'claude/ready: ramka wejścia „> ” bez wskaźnika pracy'
  },
  codex: {
    working: 'codex/working: „esc to interrupt” w linii stanu',
    blocked: 'codex/blocked: „Allow command?” … [y/N]',
    done: 'codex/ready: znak zachęty „›”',
    idle: 'codex/ready: znak zachęty „›”'
  },
  gemini: {
    working: 'gemini/working: „esc to cancel”',
    blocked: 'gemini/blocked: „Allow execution?”',
    done: 'gemini/ready: „>” i stopka modelu',
    idle: 'gemini/ready: „>” i stopka modelu'
  }
}

function explain(sim: Sim): DetectionExplain {
  const { info } = sim
  const screen = screenLines(sim.buffer).slice(-14)
  if (info.status === 'exited')
    return {
      id: info.id,
      status: info.status,
      source: 'exit',
      rule: `proces zakończony (kod ${info.exitCode ?? 0})`,
      screen
    }
  if (info.kind === 'shell') {
    return {
      id: info.id,
      status: info.status,
      source: 'activity',
      process: 'zsh',
      rule: 'brak agenta na pierwszym planie — stan z ruchu na wyjściu (2,5 s ciszy = gotowy)',
      screen
    }
  }
  const rule = DETECTION[info.kind]?.[info.status] || `${info.kind}/${info.status}: ruch na wyjściu`
  return {
    id: info.id,
    status: info.status,
    agent: info.agent,
    source: DETECTION[info.kind] ? 'manifest' : 'activity',
    rule,
    process: agentInfo(info.kind as AgentId)?.command,
    screen
  }
}

const VITEST_OUT = [
  `${green('✓')} src/store/favorites.test.ts ${gray('(14 tests)')} ${gray('41ms')}`,
  `${green('✓')} src/utils/time.test.ts ${gray('(9 tests)')} ${gray('6ms')}`,
  '',
  `${gray('Test Files')}  ${bold(green('2 passed'))} ${gray('(2)')}`,
  `     ${gray('Tests')}  ${bold(green('23 passed'))} ${gray('(23)')}`,
  `  ${gray('Duration')}  612ms`
]

const DJANGO_OUT = [
  'Found 6 test(s).',
  "Creating test database for alias 'default'...",
  'System check identified no issues (0 silenced).',
  '......',
  '-'.repeat(54),
  'Ran 6 tests in 0.412s',
  '',
  green('OK'),
  "Destroying test database for alias 'default'..."
]

const PEST_OUT = [
  `${paint('42;30', ' PASS ')} Tests\\Feature\\PostTest`,
  `${green('✓')} redaktor może utworzyć wpis               ${gray('0.21s')}`,
  `${green('✓')} tytuł jest wymagany                       ${gray('0.03s')}`,
  `${green('✓')} slug jest unikalny w obrębie bloga         ${gray('0.04s')}`,
  `${green('✓')} gość nie może publikować                  ${gray('0.02s')}`,
  '',
  `${gray('Tests:')}    ${green('4 passed')} (11 assertions)`,
  `${gray('Duration:')} 0.58s`
]

interface Profile {
  manifest: string
  src: string
  main: string
  mainLines: number
  second: string
  testFile: string
  testCmd: string
  testOut: string[]
  lintCmd: string
  lintOut: string[]
  ui: string
  change: EditAct
  auditFix: EditAct
  plan: string[]
}

const PROFILES: Record<Stack, Profile> = {
  js: {
    manifest: 'package.json',
    src: 'src',
    main: 'src/store/favorites.ts',
    mainLines: 118,
    second: 'src/components/FavoritesDrawer.tsx',
    testFile: 'src/store/favorites.test.ts',
    testCmd: 'npm run test -- src/store',
    testOut: VITEST_OUT,
    lintCmd: 'npm run lint',
    lintOut: ['> transit-board@1.4.0 lint', '> eslint . --max-warnings 0', '', green('✔ Brak uwag')],
    ui: 'src/components/SettingsForm.tsx',
    change: {
      k: 'edit',
      file: 'src/store/auth.ts',
      at: 34,
      before: [
        '  login: async (email, password) => {',
        "    const user = await http.post<User>('/api/auth/login', { email, password })"
      ],
      del: ['    set({ user })'],
      add: [
        '    set({ user })',
        '    // Ulubione gościa łączymy z listą z serwera — linie sumowane, najwyżej MAX_STOPS przystanków',
        '    await useFavorites.getState().mergeWithServer()'
      ],
      after: ['  },']
    },
    auditFix: {
      k: 'edit',
      file: 'src/components/SettingsForm.tsx',
      at: 31,
      before: ['      <div className={styles.field}>'],
      del: ['        <input name="stopCode" placeholder="Kod przystanku" />'],
      add: [
        '        <label htmlFor="stop-code">Kod przystanku</label>',
        '        <input id="stop-code" name="stopCode" inputMode="numeric" />'
      ],
      after: ['      </div>']
    },
    plan: [
      'src/store/favorites.ts — dodać akcję mergeWithServer() (suma linii, najwyżej MAX_STOPS przystanków)',
      'src/store/auth.ts — wywołać scalanie po zalogowaniu, przed przekierowaniem',
      'src/api/favorites.ts — obsłużyć 409 (przystanek zlikwidowany) i pokazać komunikat w szufladzie',
      'src/store/favorites.test.ts — przypadki: puste ulubione gościa, duplikaty, przekroczony limit'
    ]
  },
  py: {
    manifest: 'pyproject.toml',
    src: 'departures',
    main: 'departures/views.py',
    mainLines: 96,
    second: 'departures/serializers.py',
    testFile: 'departures/tests/test_export.py',
    testCmd: 'python manage.py test departures',
    testOut: DJANGO_OUT,
    lintCmd: 'ruff check .',
    lintOut: [green('All checks passed!')],
    ui: 'notifications/templates/email/line_disruption.html',
    change: {
      k: 'edit',
      file: 'departures/views.py',
      at: 36,
      before: ['        departures = self.filter_queryset(self.get_queryset()).order_by("-scheduled_at")'],
      del: [],
      add: [
        '        if departures.count() > EXPORT_LIMIT:',
        '            raise ValidationError(f"Eksport obejmuje ponad {EXPORT_LIMIT} odjazdów — zawęź zakres dat.")'
      ],
      after: [
        '        response = StreamingHttpResponse(rows_as_csv(departures.iterator(chunk_size=500)), content_type="text/csv; charset=utf-8")'
      ]
    },
    auditFix: {
      k: 'edit',
      file: 'config/settings.py',
      at: 24,
      before: ['env = environ.Env()', ''],
      del: ['DEBUG = True'],
      add: ['DEBUG = env.bool("DJANGO_DEBUG", default=False)'],
      after: ['ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=["localhost"])']
    },
    plan: [
      'departures/views.py — akcja export w DepartureViewSet, odpowiedź strumieniowa CSV',
      'departures/filters.py — filtr zakresu dat ?od=&do= (włącznie, strefa Europe/Warsaw)',
      'departures/exporters.py — nagłówek z BOM, separator „;” dla arkusza',
      'departures/tests/test_export.py — nagłówki, filtr dat, uprawnienia zespołu'
    ]
  },
  php: {
    manifest: 'composer.json',
    src: 'app',
    main: 'app/Http/Controllers/PostController.php',
    mainLines: 142,
    second: 'app/Models/Post.php',
    testFile: 'tests/Feature/PostTest.php',
    testCmd: 'php artisan test --filter=PostTest',
    testOut: PEST_OUT,
    lintCmd: './vendor/bin/pint --test',
    lintOut: [`${green('✓')} 84 files, no style issues`],
    ui: 'resources/views/posts/index.blade.php',
    change: {
      k: 'edit',
      file: 'app/Models/Post.php',
      at: 24,
      before: ['    protected static function booted(): void', '    {'],
      del: ['        static::creating(fn (Post $post) => $post->slug = Str::slug($post->title));'],
      add: [
        '        static::creating(function (Post $post) {',
        "            $post->slug ??= Str::slug($post->title, language: 'pl');",
        '        });'
      ],
      after: ['    }']
    },
    auditFix: {
      k: 'edit',
      file: 'resources/js/editor.js',
      at: 52,
      before: ['    const content = textarea.value'],
      del: ['    preview.innerHTML = marked(content)'],
      add: ['    preview.innerHTML = DOMPurify.sanitize(marked(content))'],
      after: ['  })']
    },
    plan: [
      'app/Http/Requests/StorePostRequest.php — reguły walidacji i komunikaty po polsku',
      'app/Http/Controllers/PostController.php — store() i update() przyjmują FormRequest',
      'app/Models/Post.php — slug z polskich znaków (ą → a, ł → l), unikalny w obrębie bloga',
      'tests/Feature/PostTest.php — walidacja tytułu, unikalność sluga, uprawnienia'
    ]
  }
}

const profileOf = (sim: Sim): Profile => PROFILES[stackOf(sim.info.projectId)]

const FAVORITES_SCENARIO: Scenario = {
  acts: [
    { k: 'say', text: 'Zaczynam od plików zadania i stanu pracy.' },
    { k: 'read', file: '.skribly/tasks/WEB-142/TASK.md', lines: 54 },
    { k: 'read', file: '.skribly/tasks/WEB-142/STATE.md', lines: 21 },
    { k: 'search', pattern: 'useFavorites|saveFavorites', path: 'src', found: 7 },
    { k: 'read', file: 'src/store/favorites.ts', lines: 118 },
    {
      k: 'todo',
      items: [
        ['Łączenie linii i limit przystanków w addStop', false],
        ['Zapis ulubionych zalogowanego użytkownika (PUT /api/favorites)', false],
        ['Scalanie ulubionych gościa po zalogowaniu', false],
        ['Testy i sprawdzenia projektu', false]
      ]
    },
    {
      k: 'edit',
      file: 'src/store/favorites.ts',
      at: 38,
      before: ['      addStop: (stop) =>', '        set((state) => {'],
      del: ['          const stops = [...state.stops, stop]'],
      add: [
        '          const existing = state.stops.find((s) => s.id === stop.id)',
        '          const stops = existing',
        '            ? state.stops.map((s) => (s.id === stop.id ? { ...s, lines: [...new Set([...s.lines, ...stop.lines])] } : s))',
        '            : [...state.stops, stop].slice(-MAX_STOPS)',
        '          scheduleSync(stops)'
      ],
      after: ['          return { stops, open: true }']
    },
    {
      k: 'edit',
      file: 'src/api/favorites.ts',
      at: 1,
      create: true,
      del: [],
      add: [
        "import { http } from './http'",
        "import type { FavoriteStop } from '../store/favorites'",
        '',
        '/** Ulubione zalogowanego użytkownika — serwer przechowuje tylko identyfikatory, linie i czas dojścia. */',
        'export const saveFavorites = (stops: FavoriteStop[]) =>',
        "  http.put<{ stops: FavoriteStop[] }>('/api/favorites', { stops: stops.map(({ id, lines, walkMinutes }) => ({ id, lines, walkMinutes })) })",
        '',
        "export const loadFavorites = () => http.get<{ stops: FavoriteStop[] }>('/api/favorites')",
        '',
        "export const lookupStop = (code: string) => http.post<StopMatch>('/api/stops/lookup', { code: code.trim() })"
      ]
    },
    { k: 'bash', cmd: 'npm run test -- src/store', out: VITEST_OUT, approve: true },
    {
      k: 'bash',
      cmd: 'npm run typecheck',
      out: ['> transit-board@1.4.0 typecheck', '> tsc --noEmit', '', gray('(No content)')]
    },
    {
      k: 'say',
      text:
        'Gotowe — ulubione zalogowanego użytkownika zapisują się na serwerze:\n\n' +
        '  • addStop łączy linie tego samego przystanku i trzyma najwyżej 8 przystanków\n' +
        '  • nowy moduł src/api/favorites.ts wysyła listę do PUT /api/favorites (z opóźnieniem 600 ms)\n' +
        '  • 23 testy przechodzą, typecheck bez błędów\n\n' +
        'Zaktualizowałem STATE.md: etap „implementacja”, następny krok — scalanie ulubionych gościa po zalogowaniu.'
    }
  ],
  ask: 'Zrobić commit „feat(ulubione): zapis ulubionych zalogowanego użytkownika na serwerze”? Przed zatwierdzeniem pokażę listę plików.'
}

const EXPORT_SCENARIO: Scenario = {
  acts: [
    { k: 'say', text: 'Czytam zadanie #2047 i obecny widok odjazdów.' },
    { k: 'read', file: '.skribly/tasks/2047/TASK.md', lines: 38 },
    { k: 'read', file: 'departures/views.py', lines: 96 },
    { k: 'search', pattern: 'DepartureFilter', path: 'departures', found: 3 },
    {
      k: 'todo',
      items: [
        ['Akcja export w DepartureViewSet (CSV, strumieniowo)', false],
        ['Filtr zakresu dat ?od=&do=', false],
        ['Testy eksportu', false]
      ]
    },
    {
      k: 'edit',
      file: 'departures/views.py',
      at: 30,
      before: ['    filterset_class = DepartureFilter', ''],
      del: [],
      add: [
        '    @action(detail=False, methods=["get"], url_path="export")',
        '    def export(self, request):',
        '        """CSV strumieniowo — duże eksporty nie trzymają całego pliku w pamięci."""',
        '        departures = self.filter_queryset(self.get_queryset()).order_by("-scheduled_at")',
        '        response = StreamingHttpResponse(rows_as_csv(departures.iterator(chunk_size=500)), content_type="text/csv; charset=utf-8")',
        '        response["Content-Disposition"] = \'attachment; filename="opoznienia.csv"\'',
        '        return response'
      ]
    },
    {
      k: 'edit',
      file: 'departures/exporters.py',
      at: 1,
      create: true,
      del: [],
      add: [
        'import csv',
        'from io import StringIO',
        '',
        'HEADER = ["Linia", "Przystanek", "Planowo", "Rzeczywiście", "Opóźnienie (min)"]',
        '',
        '',
        'def _line(values):',
        '    buffer = StringIO()',
        '    csv.writer(buffer, delimiter=";").writerow(values)',
        '    return buffer.getvalue()',
        '',
        '',
        'def rows_as_csv(departures):',
        '    yield "\\ufeff" + _line(HEADER)'
      ]
    },
    { k: 'bash', cmd: 'python manage.py test departures', out: DJANGO_OUT, approve: true },
    { k: 'bash', cmd: 'ruff check departures', out: [green('All checks passed!')] },
    {
      k: 'say',
      text:
        'Eksport działa: GET /api/departures/export/?od=2026-10-01&do=2026-10-31 zwraca CSV (separator „;”, BOM dla arkusza).\n' +
        'Dodałem 6 testów — nagłówki, filtr dat, uprawnienia zespołu. STATE.md zaktualizowany.'
    }
  ],
  ask: 'W komentarzu Ady jest limit 50 000 wierszy na eksport — dodać go teraz, czy zostawić na osobne zadanie?'
}

const NOTES_SCENARIO: Scenario = {
  acts: [
    { k: 'say', text: 'Sprawdzam kontroler wpisów i obecną walidację formularza.' },
    { k: 'read', file: 'app/Http/Controllers/PostController.php', lines: 142 },
    { k: 'search', pattern: '->validate(', path: 'app/Http', found: 5 },
    {
      k: 'edit',
      file: 'app/Http/Requests/StorePostRequest.php',
      at: 1,
      create: true,
      del: [],
      add: [
        '<?php',
        '',
        'namespace App\\Http\\Requests;',
        '',
        'use Illuminate\\Foundation\\Http\\FormRequest;',
        'use Illuminate\\Validation\\Rule;',
        '',
        'class StorePostRequest extends FormRequest',
        '{',
        '    public function rules(): array',
        '    {',
        '        return [',
        "            'title' => ['required', 'string', 'max:160'],",
        "            'slug' => ['nullable', 'alpha_dash', Rule::unique('posts')->where('blog_id', $this->user()->blog_id)],",
        "            'body' => ['required', 'string'],",
        '        ];',
        '    }',
        '}'
      ]
    },
    {
      k: 'edit',
      file: 'app/Http/Controllers/PostController.php',
      at: 23,
      del: [
        '    public function store(Request $request): RedirectResponse',
        '    {',
        '        $data = $request->validate([',
        "            'title' => 'required|max:160',",
        "            'body' => 'required',",
        '        ]);'
      ],
      add: [
        '    public function store(StorePostRequest $request): RedirectResponse',
        '    {',
        '        $data = $request->validated();'
      ],
      after: ['        $post = $request->user()->posts()->create($data);']
    },
    { k: 'bash', cmd: 'php artisan test --filter=PostTest', out: PEST_OUT },
    { k: 'bash', cmd: './vendor/bin/pint --test', out: [`${green('✓')} 84 files, no style issues`] },
    {
      k: 'say',
      text:
        'Walidacja przeniesiona do StorePostRequest — kontroler ma teraz jedną linię zamiast sześciu.\n' +
        'Slug jest unikalny w obrębie bloga, a komunikaty błędów są po polsku (lang/pl/validation.php).'
    }
  ],
  ask: 'Czy to samo zrobić dla update() (UpdatePostRequest), czy wystarczy jedna klasa z regułą „sometimes”?'
}

function taskScenario(sim: Sim, key: string): Scenario {
  if (key === 'WEB-142') return FAVORITES_SCENARIO
  if (key === '2047') return EXPORT_SCENARIO
  if (key === 'API-21') return NOTES_SCENARIO
  const prof = profileOf(sim)
  const dir = `.skribly/tasks/${safeKey(key)}`
  return {
    acts: [
      { k: 'say', text: `Pracujemy nad ${key}. Najpierw treść zadania i stan pracy.` },
      { k: 'read', file: `${dir}/TASK.md`, lines: 42 },
      { k: 'read', file: `${dir}/STATE.md`, lines: 14 },
      { k: 'search', pattern: key.toLowerCase().replace(/[^a-z]/g, '') || 'TODO', path: prof.src, found: 4 },
      { k: 'read', file: prof.main, lines: prof.mainLines },
      {
        k: 'say',
        text: `Plan:\n\n${prof.plan.map((p, i) => `  ${i + 1}. ${p}`).join('\n')}\n\nZapisałem go w ${dir}/STATE.md (etap: analiza).`
      }
    ],
    ask: 'Zaczynam od punktu 1? Kod zmienię dopiero po Twoim „ok”.'
  }
}

function freeScenario(sim: Sim, text: string): Scenario {
  const prof = profileOf(sim)
  const word = (text.match(/[\p{L}\d_-]{5,}/gu) || []).toSorted((a, b) => b.length - a.length)[0] || 'TODO'
  return {
    acts: [
      { k: 'search', pattern: word.toLowerCase(), path: prof.src, found: 2 + (word.length % 5) },
      { k: 'read', file: prof.main, lines: prof.mainLines },
      { k: 'read', file: prof.second, lines: 64 },
      {
        k: 'say',
        text: `Rozumiem. Proponuję:\n\n${prof.plan
          .slice(0, 3)
          .map((p, i) => `  ${i + 1}. ${p}`)
          .join('\n')}`
      }
    ],
    ask: 'Czy mam wprowadzić te zmiany?'
  }
}

function scenarioFor(sim: Sim, prompt: string): Scenario {
  const prof = profileOf(sim)
  const project = findProject(sim.info.projectId)
  if (prompt.startsWith('Audyt')) {
    const count = /znalazł (\d+)/.exec(prompt)?.[1] || 'kilka'
    return {
      acts: [
        { k: 'say', text: `Audyt wskazał ${count} problemów. Zaczynam od najpoważniejszych.` },
        { k: 'read', file: prof.auditFix.file, lines: 88 },
        prof.auditFix,
        { k: 'read', file: prof.ui, lines: 112 },
        { k: 'bash', cmd: prof.lintCmd, out: prof.lintOut },
        {
          k: 'say',
          text: 'Poprawione: 3 z 4 wybranych znalezisk. Czwarte (kontrast w motywie partnera) wymaga zmiany tokenów kolorów — wolę to uzgodnić.'
        }
      ],
      ask: 'Przejrzysz różnice w widoku Kod, zanim pójdę dalej?'
    }
  }
  if (prompt.startsWith('Przejmujesz')) {
    const st = project ? repoOf(project.id).status : undefined
    return {
      acts: [
        {
          k: 'read',
          file: sim.info.taskKey ? `.skribly/tasks/${safeKey(sim.info.taskKey)}/STATE.md` : 'STATE.md',
          lines: 26
        },
        { k: 'bash', cmd: 'git status --short', out: st ? statusShort(st).slice(0, 8) : ['(czysto)'] },
        {
          k: 'bash',
          cmd: 'git diff --stat',
          out: [
            ' src/components/FavoritesDrawer.tsx | 34 +++++++++++++----',
            ' src/store/favorites.ts             | 21 ++++++---',
            ' 2 files changed, 41 insertions(+), 14 deletions(-)'
          ]
        },
        {
          k: 'say',
          text: 'Stan pracy:\n\n  1. Zapis ulubionych na serwerze — zrobiony i przetestowany\n  2. Kody przystanków — formularz gotowy, brakuje komunikatu dla 404\n  3. Następny krok: scalanie ulubionych gościa po zalogowaniu'
        }
      ],
      ask: 'Kontynuuję od punktu 3?'
    }
  }
  if (/^\/project-docs|\.docs\//.test(prompt)) {
    return {
      acts: [
        { k: 'read', file: '.docs/ARCHITECTURE.md', lines: 22 },
        { k: 'read', file: prof.manifest, lines: 46 },
        { k: 'search', pattern: 'export (function|const)', path: prof.src, found: 38 },
        {
          k: 'edit',
          file: '.docs/ARCHITECTURE.md',
          at: 12,
          before: ['## Moduły i przepływ danych', ''],
          del: [
            '_Do uzupełnienia przez agenta: główne moduły, odpowiedzialności, przepływ żądania od wejścia do zapisu._'
          ],
          add: [
            '- **store/** — stan aplikacji (ulubione, sesja); jedyne miejsce zapisu do localStorage',
            '- **api/** — warstwa HTTP z ponawianiem przy 502; każdy moduł = jeden zasób REST',
            '- **pages/** — trasy React Router, leniwie ładowane',
            '',
            'Żądanie: komponent → akcja store → api/* → odpowiedź → odświeżenie listy w store.'
          ]
        },
        {
          k: 'edit',
          file: '.docs/COMMANDS.md',
          at: 5,
          before: ['|---|---|'],
          del: [],
          add: (project?.config.checks || []).map((c) => `| \`${c}\` | sprawdzenie uruchamiane też w CI |`)
        }
      ],
      ask: 'Pokazać propozycję AGENTS.md (do 30 linii, odsyła do .docs/)? Nie zapiszę jej bez Twojej zgody.'
    }
  }
  if (/Claude Design/.test(prompt)) {
    const dir = /W (\S+) jest paczka/.exec(prompt)?.[1] || '.skribly/design'
    return {
      acts: [
        { k: 'bash', cmd: `ls ${dir}`, out: ['HANDOFF.md  assets  index.html  styles.css  tokens.json'] },
        { k: 'read', file: `${dir}/HANDOFF.md`, lines: 64 },
        { k: 'read', file: `${dir}/tokens.json`, lines: 48 },
        { k: 'read', file: prof.second, lines: 72 },
        {
          k: 'say',
          text: 'Plan wdrożenia:\n\n  1. Tokeny kolorów i typografii → src/styles/tokens.css (bez zmiany nazw istniejących)\n  2. Nowa szuflada ulubionych z istniejących Button i Card\n  3. Stan pusty i komunikaty błędów z paczki, teksty bez zmian\n  4. Podgląd na desktopie i telefonie, kontrast i kolejność fokusu'
        }
      ],
      ask: 'Zaczynam od tokenów i szuflady ulubionych — ok?'
    }
  }
  if (sim.info.taskKey) return taskScenario(sim, sim.info.taskKey)
  const task = /(?:^|\s)[/$]task\s+(\S+)/.exec(prompt)?.[1]
  if (task) return taskScenario(sim, task)
  if (/API-21|FormRequest/.test(prompt)) return NOTES_SCENARIO
  return freeScenario(sim, prompt)
}

function replyFor(sim: Sim, text: string): Scenario {
  const prof = profileOf(sim)
  const project = findProject(sim.info.projectId)
  if (/commit/i.test(text)) {
    const st = project ? repoOf(project.id).status : undefined
    const message = project ? proposal(project).message : 'feat: zmiany'
    return {
      acts: [
        { k: 'bash', cmd: 'git status --short', out: st ? statusShort(st) : ['(czysto)'] },
        {
          k: 'bash',
          cmd: 'git diff --staged --stat',
          out: [
            ' src/api/favorites.ts   | 18 ++++++++++++++++++',
            ' src/store/favorites.ts | 21 ++++++++++++++-------',
            ' 2 files changed, 33 insertions(+), 6 deletions(-)'
          ]
        },
        {
          k: 'say',
          text: `Proponowana wiadomość (styl z historii projektu):\n\n    ${message}\n\nBez stopki Co-Authored-By.`
        }
      ],
      ask: 'Commitować te 2 pliki?'
    }
  }
  if (/zapisz|stan pracy|STATE|przeka/i.test(text)) {
    const file = sim.info.taskKey ? `.skribly/tasks/${safeKey(sim.info.taskKey)}/STATE.md` : '.tasks/STATE.md'
    return {
      acts: [
        { k: 'read', file, lines: 21 },
        {
          k: 'edit',
          file,
          at: 3,
          before: [`# Stan: ${sim.info.taskKey || 'praca bieżąca'}`, ''],
          del: ['Etap: analiza'],
          add: [
            'Etap: implementacja',
            'Następny krok: scalanie ulubionych gościa po zalogowaniu (src/store/auth.ts)',
            '',
            '## Zrobione',
            '- zapis ulubionych na serwerze + testy',
            '- formularz kodu przystanku'
          ]
        }
      ],
      ask: `Zapisane w ${file} — inny agent może przejąć pracę od „Następny krok”.`
    }
  }
  if (/^\s*(ok|tak|dalej|zaczynaj|jasne|go|yes|działaj)\b/i.test(text)) {
    return {
      acts: [
        prof.change,
        { k: 'bash', cmd: prof.testCmd, out: prof.testOut, approve: sim.info.kind === 'claude' },
        { k: 'say', text: 'Zrobione, sprawdzenia przechodzą. Zaktualizowałem STATE.md.' }
      ],
      ask: 'Następny punkt planu?'
    }
  }
  if (/test/i.test(text)) {
    return { acts: [{ k: 'bash', cmd: prof.testCmd, out: prof.testOut }], ask: 'Wszystko zielone. Coś jeszcze?' }
  }
  return freeScenario(sim, text)
}

function shellOutput(sim: Sim, cmd: string): string {
  const project = findProject(sim.info.projectId)
  const first = cmd.split(/\s+/)[0]
  if (!cmd) return ''
  if (cmd === 'pwd') return sim.info.cwd
  if (cmd === 'whoami') return 'demo'
  if (first === 'echo') return cmd.slice(5)
  if (first === 'ls') {
    if (!project) return 'Desktop  Documents  Downloads  Projekty'
    return filesOf(project)
      .map((f) => f.split('/')[0])
      .filter((n, i, all) => all.indexOf(n) === i)
      .map((n) => (filesOf(project).some((f) => f.startsWith(`${n}/`)) ? bold(blue(n)) : n))
      .join('  ')
  }
  if (project && cmd.startsWith('git status')) {
    const st = repoOf(project.id).status
    return [
      `On branch ${st.branch}`,
      st.upstream ? `Your branch is ahead of '${st.upstream}' by ${st.ahead} commits.` : '',
      '',
      ...statusShort(st)
    ].join('\n')
  }
  if (project && /^git (log|lg)/.test(cmd))
    return repoOf(project.id)
      .log.slice(0, 10)
      .map((c) => `${yellow(c.hash.slice(0, 7))} ${c.subject}`)
      .join('\n')
  if (project && cmd.startsWith('git branch')) {
    const r = repoOf(project.id)
    return r.local.map((b) => (b === r.status.branch ? `* ${green(b)}` : `  ${b}`)).join('\n')
  }
  if (/^(npm|pnpm|yarn)( run)? test|^npx vitest/.test(cmd)) return VITEST_OUT.map((l) => ` ${l}`).join('\n')
  if (/manage\.py test/.test(cmd)) return DJANGO_OUT.join('\n')
  if (/artisan test/.test(cmd)) return PEST_OUT.map((l) => `  ${l}`).join('\n')
  if (AGENTS.some((a) => a.command === first))
    return gray('Tryb pokazowy: sesje agentów uruchamia się przyciskiem „Nowa sesja” w widoku Agenci.')
  return `${gray('(tryb pokazowy)')} polecenie „${first}” nie jest tu wykonywane`
}

function runShell(sim: Sim, cmd: string): void {
  if (cmd === 'clear') {
    write(sim, `${CSI}2J${CSI}H${SHELL.prompt(sim.info)}`)
    return
  }
  const out = shellOutput(sim, cmd)
  if (cmd) setStatus(sim, 'working')
  setTimeout(
    () => {
      if (!sims.has(sim.info.id)) return
      write(sim, `${out ? `${out}\n` : ''}${SHELL.prompt(sim.info)}`)
      setStatus(sim, 'idle')
    },
    cmd ? 260 : 0
  )
}

const VITE_DEV = [
  '',
  `${gray('>')} transit-board@1.4.0 dev`,
  `${gray('>')} vite --port 5173`,
  '',
  '',
  `  ${bold(green('VITE'))} ${green('v6.3.5')}  ${gray('ready in')} ${bold('412')} ${gray('ms')}`,
  '',
  `  ${green('➜')}  ${bold('Local')}:   ${cyan('http://localhost:5173/')}`,
  `  ${green('➜')}  ${gray('Network: use --host to expose')}`,
  `  ${green('➜')}  ${gray('press h + enter to show help')}`,
  `${gray('14:12:07')} ${bold(cyan('[vite]'))} ${green('hmr update')} ${gray('/src/components/FavoritesDrawer.tsx')}`,
  `${gray('14:16:41')} ${bold(cyan('[vite]'))} ${green('hmr update')} ${gray('/src/store/favorites.ts, /src/components/FavoritesDrawer.tsx')}`,
  `${gray('14:21:03')} ${bold(cyan('[vite]'))} ${green('hmr update')} ${gray('/src/hooks/useStopCode.ts')}`,
  ''
].join('\n')

const chatTokens = new Map<string, number>()

function chatReply(
  text: string,
  agent: AgentId,
  cwd: string
): { lead: string; tool: { name: string; detail: string }; body: string } {
  const project = projects.find((p) => p.path === cwd)
  const prof = PROFILES[stackOf(project?.id)]
  if (/test/i.test(text)) {
    return {
      lead: 'Uruchamiam tylko testy, których dotyczy zmiana.',
      tool: { name: 'Bash', detail: prof.testCmd },
      body:
        '\n\nWynik: **wszystkie testy przechodzą** (23, 612 ms).\n\n' +
        `- \`${prof.testFile}\` — łączenie linii, limit przystanków, usuwanie\n- \`src/utils/time.test.ts\` — minuty do odjazdu i zmiana czasu\n\n` +
        'Brakuje testu scalania ulubionych gościa po zalogowaniu — mogę go dopisać.'
    }
  }
  if (/commit/i.test(text)) {
    const message = project ? proposal(project).message : 'feat: zmiany'
    return {
      lead: 'Sprawdzam, co jest w poczekalni.',
      tool: { name: 'Bash', detail: 'git diff --staged --stat' },
      body: `\n\nW poczekalni są 3 pliki. Proponuję wiadomość w stylu historii projektu:\n\n\`\`\`\n${message}\n\`\`\`\n\nBez stopki Co-Authored-By. Jeśli chcesz, rozbiję to na dwa commity: logikę ulubionych i interfejs.`
    }
  }
  if (/błąd|bug|nie działa|error|dlaczego|czemu/i.test(text)) {
    return {
      lead: 'Szukam miejsca, w którym to się dzieje.',
      tool: { name: 'Grep', detail: `"minutesUntil" w ${prof.src}/` },
      body:
        '\n\nPrzyczyna: minuty do odjazdu były liczone **z godziny zegarowej**, więc w noc zmiany czasu na zimowy wynik różnił się o 60 minut.\n\n' +
        '```ts\nreturn Math.max(0, Math.round((Date.parse(departure) - now.getTime()) / 60_000))\n```\n\n' +
        'Teraz różnica liczona jest ze znaczników UTC. Test `liczy minuty do odjazdu w noc zmiany czasu` odtwarza zgłoszony przypadek (25.10.2026, 2:50 → odjazd za 12 min).'
    }
  }
  return {
    lead: 'Najpierw zajrzę do kodu.',
    tool: { name: 'Read', detail: prof.main },
    body:
      `\n\nW \`${prof.main}\` cała logika jest w jednym miejscu, więc zmiana jest prosta:\n\n` +
      prof.plan
        .slice(0, 3)
        .map((p, i) => `${i + 1}. ${p}`)
        .join('\n') +
      `\n\n${agent === 'claude' ? 'Mogę to zrobić w trybie edycji albo przygotować plan w SPEC.md.' : 'Daj znać, czy wprowadzić zmiany.'}`
  }
}

function chunks(text: string, size = 22): string[] {
  const out: string[] = []
  let rest = text
  while (rest.length > size) {
    const cut = rest.indexOf(' ', size)
    if (cut < 0) break
    out.push(rest.slice(0, cut + 1))
    rest = rest.slice(cut + 1)
  }
  if (rest) out.push(rest)
  return out
}

const JIRA = 'https://jira.demo.skribly.test'
const REDMINE = 'https://redmine.demo.skribly.test'

let trackers: TrackerAccount[] = [
  { id: 'trk-jira', kind: 'jira', name: 'Jira — Pracownia Lipowa', url: JIRA, user: USER.email, hasSecret: true },
  { id: 'trk-redmine', kind: 'redmine', name: 'Redmine — Pracownia Lipowa', url: REDMINE, hasSecret: true }
]

const TASKS: Task[] = [
  {
    key: 'WEB-142',
    trackerId: 'trk-jira',
    trackerKind: 'jira',
    title: 'Ulubione przystanki: synchronizacja między urządzeniami i kody przystanków',
    status: 'W toku',
    priority: 'High',
    url: `${JIRA}/browse/WEB-142`,
    updated: iso(25 * MIN),
    assignee: USER.name,
    labels: labelNames(DEMO_TASK_LABELS['WEB-142']),
    project: projectName('website-refresh')
  },
  {
    key: 'WEB-150',
    trackerId: 'trk-jira',
    trackerKind: 'jira',
    title: 'Formularz ustawień: etykiety pól i kontrast przycisków (WCAG 2.2 AA)',
    status: 'Do zrobienia',
    priority: 'Highest',
    url: `${JIRA}/browse/WEB-150`,
    updated: iso(3 * HOUR),
    assignee: USER.name,
    labels: labelNames(DEMO_TASK_LABELS['WEB-150']),
    project: projectName('website-refresh')
  },
  {
    key: 'WEB-147',
    trackerId: 'trk-jira',
    trackerKind: 'jira',
    title: 'Strona przystanku: galeria zdjęć z powiększeniem i obsługą klawiatury',
    status: 'Code review',
    priority: 'Medium',
    url: `${JIRA}/browse/WEB-147`,
    updated: iso(20 * HOUR),
    assignee: USER.name,
    labels: labelNames(DEMO_TASK_LABELS['WEB-147']),
    project: projectName('website-refresh')
  },
  {
    key: 'WEB-139',
    trackerId: 'trk-jira',
    trackerKind: 'jira',
    title: 'Błędny czas do odjazdu w noc zmiany czasu na zimowy',
    status: 'Do weryfikacji',
    priority: 'High',
    url: `${JIRA}/browse/WEB-139`,
    updated: iso(2 * DAY),
    assignee: USER.name,
    labels: labelNames(DEMO_TASK_LABELS['WEB-139']),
    project: projectName('website-refresh')
  },
  {
    key: 'WEB-151',
    trackerId: 'trk-jira',
    trackerKind: 'jira',
    title: 'Filtry linii: zapamiętywanie ostatnio wybranych linii i typów pojazdów',
    status: 'Do zrobienia',
    priority: 'Medium',
    url: `${JIRA}/browse/WEB-151`,
    updated: iso(4 * DAY),
    assignee: USER.name,
    labels: labelNames(DEMO_TASK_LABELS['WEB-151']),
    project: projectName('website-refresh')
  },
  {
    key: '2047',
    trackerId: 'trk-redmine',
    trackerKind: 'redmine',
    title: 'Eksport opóźnień do CSV z filtrowaniem po dacie',
    status: 'W realizacji',
    priority: 'Wysoki',
    url: `${REDMINE}/issues/2047`,
    updated: iso(2 * HOUR),
    assignee: USER.name,
    labels: labelNames(DEMO_TASK_LABELS['2047']),
    project: projectName('mobile-app')
  },
  {
    key: '2051',
    trackerId: 'trk-redmine',
    trackerKind: 'redmine',
    title: 'Limit zapytań (throttling) dla publicznego API odjazdów',
    status: 'Nowy',
    priority: 'Normalny',
    url: `${REDMINE}/issues/2051`,
    updated: iso(6 * HOUR),
    assignee: USER.name,
    labels: labelNames(DEMO_TASK_LABELS['2051']),
    project: projectName('mobile-app')
  },
  {
    key: '2039',
    trackerId: 'trk-redmine',
    trackerKind: 'redmine',
    title: 'Powiadomienie e-mail o utrudnieniach na obserwowanej linii',
    status: 'Informacja zwrotna',
    priority: 'Niski',
    url: `${REDMINE}/issues/2039`,
    updated: iso(3 * DAY),
    assignee: USER.name,
    labels: labelNames(DEMO_TASK_LABELS['2039']),
    project: projectName('mobile-app')
  }
]

const TASK_DETAILS: Record<string, Pick<Task, 'description' | 'comments' | 'attachments'>> = {
  'WEB-142': {
    description:
      '## Kontekst\n\nUżytkownicy sprawdzają odjazdy na telefonie i komputerze — ulubione przystanki powinny być te same na obu urządzeniach. Dziś żyją tylko w `localStorage`.\n\n' +
      '## Zakres\n\n- zapis ulubionych zalogowanego użytkownika na serwerze (`PUT /api/favorites`, opóźnienie ~0,5 s)\n- po zalogowaniu: scalenie ulubionych gościa z listą z serwera (linie sumowane, najwyżej 8 przystanków)\n' +
      '- pole „Kod przystanku” w szufladzie ulubionych, wyszukiwanie przez `POST /api/stops/lookup`\n- komunikat błędu przy nieznanym kodzie, czytelny dla czytnika ekranu\n\n' +
      '## Kryteria akceptacji\n\n- [ ] ulubione widoczne na drugim urządzeniu po odświeżeniu\n- [ ] kod `1042` dodaje przystanek „Rynek” z jego liniami\n- [x] lista nie przekracza 8 przystanków\n- [ ] testy jednostkowe dla łączenia i scalania\n\nMakieta: Figma → *Tablica / Ulubione v3*.',
    attachments: [
      {
        name: 'makieta-ulubionych-v3.png',
        url: `${JIRA}/secure/attachment/1/makieta-ulubionych-v3.png`,
        size: 412_000
      },
      { name: 'kody-przystankow.docx', url: `${JIRA}/secure/attachment/2/kody-przystankow.docx`, size: 58_000 },
      {
        name: 'zasady-synchronizacji.html',
        url: `${JIRA}/secure/attachment/3/zasady-synchronizacji.html`,
        size: 14_000
      }
    ],
    comments: [
      {
        author: castName('marta'),
        date: iso(2 * DAY + 3 * HOUR),
        body: 'Endpoint `PUT /api/favorites` jest już na stagingu. Zwraca **409**, gdy przystanek zlikwidowano — warto to obsłużyć w szufladzie.'
      },
      {
        author: castName('celina'),
        date: iso(DAY + 5 * HOUR),
        body: 'Kolejność przystanków (przeciąganie) też wchodzi w zakres, ale może trafić do osobnego MR.'
      },
      {
        author: USER.name,
        date: iso(3 * HOUR),
        body: 'Zapis na serwerze gotowy, zostało scalanie ulubionych gościa po zalogowaniu.'
      },
      {
        author: castName('marta'),
        date: iso(40 * MIN),
        body: DEMO_CHANGE_COMMENT
      }
    ]
  },
  'WEB-150': {
    description:
      'Audyt dostępności przed wydaniem 1.5.0 wykazał problemy w formularzu „Ustawienia tablicy”.\n\n' +
      '- pola **Kod przystanku** i **Promień wyszukiwania** nie mają etykiet (`<label>`), tylko placeholder\n- przycisk „Wróć” (`.btn-secondary`) ma kontrast 2,9:1 — wymagane 4,5:1\n- po błędzie walidacji fokus nie przechodzi do pierwszego błędnego pola\n\n' +
      'Kryterium: WCAG 2.2 AA (1.3.1, 1.4.3, 3.3.1, 2.4.3). Raport axe w załączniku.',
    comments: [
      {
        author: castName('celina'),
        date: iso(5 * HOUR),
        body: 'To blokuje wydanie — dostępność jest w kryteriach wydania 1.5.0.'
      }
    ]
  },
  'WEB-147': {
    description:
      'Galeria na stronie przystanku: miniatury, powiększenie po kliknięciu (lightbox), przewijanie strzałkami i Esc do zamknięcia. Zdjęcia w WebP z `srcset`.\n\nMR: !88 — czeka na przegląd.',
    comments: [
      {
        author: castName('marta'),
        date: iso(20 * HOUR),
        body: 'W lightboxie brakuje pułapki fokusu — Tab ucieka pod spód.'
      }
    ]
  },
  'WEB-139': {
    description:
      'Kroki:\n\n1. Ustaw zegar na 25.10.2026, 2:50 (noc zmiany czasu)\n2. Otwórz przystanek „Rynek”, linia 4\n\nOczekiwane: **za 12 min**. Jest: za 72 min.\n\nPoprawka w `minutesUntil` — różnica liczona ze znaczników UTC.',
    comments: [{ author: USER.name, date: iso(2 * DAY), body: 'Poprawione w !85, proszę o weryfikację na stagingu.' }]
  },
  'WEB-151': {
    description:
      'Po powrocie do tablicy użytkownik powinien zobaczyć ostatnio wybrane linie i typy pojazdów (zapis w `sessionStorage`, nie w adresie).',
    comments: []
  },
  '2047': {
    description:
      'Zespół potrzebuje eksportu opóźnień do arkusza, żeby porównać miesiące.\n\n- `GET /api/departures/export/?od=RRRR-MM-DD&do=RRRR-MM-DD`\n- kolumny: linia, przystanek, planowo, rzeczywiście, opóźnienie w minutach\n- tylko dla zespołu (`is_staff`)\n- CSV z separatorem `;` i BOM, żeby arkusz pokazał polskie znaki',
    comments: [
      {
        author: castName('ben'),
        date: iso(DAY),
        body: 'Please cap one export at **50,000 rows**; longer ranges get split by month.'
      },
      {
        author: USER.name,
        date: iso(2 * HOUR),
        body: 'Endpoint i testy gotowe na gałęzi feature/2047-eksport-csv, limit dodam po potwierdzeniu.'
      }
    ]
  },
  '2051': {
    description:
      'Publiczne `/api/departures/` jest odpytywane przez skrypty co kilka sekund. Limit: 120 zapytań/min na IP dla anonimowych, 600 dla zarejestrowanych kluczy (`ScopedRateThrottle`).',
    comments: []
  },
  '2039': {
    description:
      'Użytkownik dostaje e-mail, gdy na obserwowanej linii pojawi się utrudnienie (objazd, opóźnienie ponad 10 min, odwołany kurs). Szablon HTML + wersja tekstowa, wysyłka przez Celery.',
    comments: [
      {
        author: castName('ben'),
        date: iso(3 * DAY),
        body: 'Waiting for the template text from Celina; on hold until then.'
      }
    ]
  }
}

const mockNotes: Record<string, string> = {}
const mockTaskFiles: Record<string, TaskFile[]> = {
  'WEB-142': [
    {
      name: 'makieta-ulubionych-v3.png',
      rel: 'attachments/makieta-ulubionych-v3.png',
      path: '/demo/.skribly/tasks/WEB-142/attachments/makieta-ulubionych-v3.png',
      size: 412_000,
      source: 'tracker',
      image: true
    },
    {
      name: 'kody-przystankow.docx',
      rel: 'attachments/kody-przystankow.docx',
      path: '/demo/.skribly/tasks/WEB-142/attachments/kody-przystankow.docx',
      size: 58_000,
      source: 'tracker',
      image: false,
      text: 'attachments/kody-przystankow.docx.txt'
    },
    {
      name: 'zasady-synchronizacji.html',
      rel: 'attachments/zasady-synchronizacji.html',
      path: '/demo/.skribly/tasks/WEB-142/attachments/zasady-synchronizacji.html',
      size: 14_000,
      source: 'tracker',
      image: false,
      text: 'attachments/zasady-synchronizacji.html.txt'
    },
    {
      name: 'notatki-ze-spotkania.pdf',
      rel: 'attachments/user/notatki-ze-spotkania.pdf',
      path: '/demo/.skribly/tasks/WEB-142/attachments/user/notatki-ze-spotkania.pdf',
      size: 96_000,
      source: 'user',
      image: false
    }
  ]
}
const DEMO_NOTES =
  'Chodzi o ulubione zalogowanego użytkownika, nie o gościa.\nZacznij od src/store/favorites.ts i src/components/FavoritesDrawer.tsx.\nNie ruszaj src/legacy/favoritesStorage.ts (używa go aplikacja mobilna) ani migracji w db/.'

let opencodeDemo: OpencodeProviderInfo[] = []
const demoDescriptions = new Map<string, string>()
const demoLabels: TaskLabels = {}

let localTaskList: LocalTask[] = [
  {
    key: 'WEB-142',
    projectId: 'demo-web',
    title: 'Ulubione przystanki: synchronizacja między urządzeniami i kody przystanków',
    branch: 'feature/WEB-142-ulubione',
    stage: 'implementacja',
    dir: `${HOME}/Projekty/transit-board/.skribly/tasks/WEB-142`,
    updated: iso(14 * MIN),
    next: 'scalanie ulubionych gościa z listą z serwera po zalogowaniu'
  },
  {
    key: '2047',
    projectId: 'demo-api',
    title: 'Eksport opóźnień do CSV z filtrowaniem po dacie',
    branch: 'feature/2047-eksport-csv',
    stage: 'weryfikacja',
    dir: `${HOME}/Projekty/api-django/.skribly/tasks/2047`,
    updated: iso(2 * HOUR),
    next: 'potwierdzić z Benem limit wierszy w jednym eksporcie'
  }
]

interface Repo {
  status: GitStatus
  log: GitCommit[]
  local: string[]
  remote: string[]
}

interface LogStep {
  on: string
  s: string
  who?: number
  from?: string
  merge?: string
  tag?: string
}

type Author = [string, string]

const castAuthors = (...keys: CastPersonKey[]): Author[] => keys.map((k) => [castPerson(k).name, castPerson(k).email])
const WEB_AUTHORS = castAuthors('anna', 'marta', 'celina')
const API_AUTHORS = castAuthors('anna', 'ben')
const NOTES_AUTHORS = castAuthors('anna', 'daniel')

const WEB_LOG: LogStep[] = [
  { on: 'main', s: 'chore: inicjalizacja projektu (Vite + React + TypeScript)' },
  { on: 'main', s: 'build: ESLint, Prettier i Vitest w konfiguracji projektu' },
  { on: 'main', s: 'feat(ui): bazowe komponenty Button, Input i Card', who: 1 },
  { on: 'main', s: 'feat(router): routing z React Router i leniwe ładowanie stron' },
  { on: 'main', s: 'feat(api): warstwa HTTP z obsługą błędów', who: 2 },
  { on: 'main', s: 'feat(tablica): lista odjazdów z paginacją', who: 1 },
  {
    on: 'feature/WEB-98-filtry',
    from: 'main',
    s: 'feat(filtry): panel filtrów — linia, typ pojazdu, niska podłoga',
    who: 1
  },
  { on: 'main', s: 'fix(api): ponawianie żądań przy 502 z bramki', who: 2 },
  { on: 'feature/WEB-98-filtry', s: 'feat(filtry): synchronizacja filtrów z adresem URL', who: 1 },
  { on: 'feature/WEB-98-filtry', s: 'test(filtry): testy hooka useFilters', who: 1 },
  { on: 'main', s: 'docs: uruchomienie lokalne i zmienne środowiskowe w README' },
  { on: 'main', merge: 'feature/WEB-98-filtry', s: "Merge branch 'feature/WEB-98-filtry'" },
  { on: 'main', s: 'fix(filtry): reset paginacji po zmianie filtra', who: 1 },
  { on: 'main', s: 'feat(i18n): tłumaczenia PL/EN', who: 2 },
  { on: 'main', s: 'refactor(api): warstwa HTTP oparta na fetch z przechwytywaczami' },
  { on: 'main', s: 'chore(deps): React 19.1 i Vite 6.3' },
  { on: 'main', s: 'chore(release): 1.3.0', tag: 'v1.3.0' },
  {
    on: 'feature/WEB-121-offline',
    from: 'main',
    s: 'feat(offline): service worker i zapis rozkładu w pamięci podręcznej',
    who: 2
  },
  { on: 'main', s: 'fix(przystanek): opisy alternatywne zdjęć przystanków', who: 1 },
  { on: 'feature/WEB-121-offline', s: 'feat(offline): komunikat o nieaktualnym rozkładzie', who: 2 },
  { on: 'main', s: 'perf(tablica): wirtualizacja długich list odjazdów' },
  { on: 'feature/WEB-121-offline', s: 'fix(offline): sprawdzanie wersji feedu GTFS', who: 2 },
  { on: 'feature/WEB-121-offline', s: 'test(offline): testy pracy bez sieci', who: 2 },
  { on: 'main', merge: 'feature/WEB-121-offline', s: 'Merge pull request #57 from feature/WEB-121-offline' },
  { on: 'main', s: 'feat(konto): historia wyszukiwań w profilu', who: 1 },
  { on: 'main', s: 'fix(czas): minuty do odjazdu w noc zmiany czasu' },
  { on: 'main', s: 'feat(seo): meta tagi i dane strukturalne BusStop', who: 2 },
  { on: 'main', s: 'chore(release): 1.4.0', tag: 'v1.4.0' },
  {
    on: 'feature/WEB-142-ulubione',
    from: 'main',
    s: 'feat(ulubione): stan ulubionych w zustand z zapisem w localStorage'
  },
  { on: 'main', s: 'fix(auth): odświeżanie tokenu przed wygaśnięciem', who: 2 },
  { on: 'feature/WEB-142-ulubione', s: 'feat(ulubione): szuflada ulubionych z listą linii' },
  { on: 'main', s: 'ci: cache zależności w GitHub Actions', who: 2 },
  {
    on: 'fix/WEB-138-kontrast',
    from: 'main',
    s: 'fix(a11y): kontrast przycisków drugorzędnych (WCAG 1.4.3)',
    who: 1
  },
  { on: 'feature/WEB-142-ulubione', s: 'feat(ulubione): kody przystanków z wyszukiwaniem w API' },
  { on: 'fix/WEB-138-kontrast', s: 'fix(a11y): widoczny fokus w menu linii', who: 1 },
  { on: 'feature/WEB-142-ulubione', s: 'test(ulubione): testy łączenia, limitu i usuwania' },
  { on: 'main', merge: 'fix/WEB-138-kontrast', s: 'Merge pull request #61 from fix/WEB-138-kontrast', who: 2 },
  { on: 'feature/WEB-147-galeria', from: 'main', s: 'feat(przystanek): galeria zdjęć z miniaturami', who: 1 },
  { on: 'main', s: 'fix(ustawienia): blokada podwójnego zapisu formularza', who: 2 },
  { on: 'feature/WEB-142-ulubione', merge: 'main', s: "Merge branch 'main' into feature/WEB-142-ulubione" },
  { on: 'feature/WEB-147-galeria', s: 'feat(przystanek): lightbox z obsługą klawiatury', who: 1 },
  { on: 'main', s: 'docs(api): opis endpointów odjazdów', who: 2 },
  { on: 'feature/WEB-142-ulubione', s: 'feat(ulubione): zapis ulubionych zalogowanego użytkownika na serwerze' },
  { on: 'fix/WEB-150-wcag-formularze', from: 'main', s: 'fix(a11y): etykiety pól w formularzu ustawień' },
  { on: 'feature/WEB-142-ulubione', s: 'feat(ulubione): licznik w nagłówku i animacja dodania przystanku' },
  { on: 'feature/WEB-142-ulubione', s: 'fix(ulubione): najwyżej 8 przystanków na liście' }
]

const API_LOG: LogStep[] = [
  { on: 'main', s: '#1980 - Szkielet projektu Django REST Framework' },
  { on: 'develop', from: 'main', s: '#1984 - Model odjazdu i przystanku' },
  { on: 'develop', s: '#1985 - Serializery i widoki odjazdów', who: 1 },
  { on: 'develop', s: '#1991 - Uwierzytelnianie JWT (simplejwt)', who: 1 },
  { on: 'feature/2012-paginacja', from: 'develop', s: '#2012 - Paginacja kursorowa listy odjazdów' },
  { on: 'develop', s: '#2003 - Testy uprawnień do odjazdów', who: 1 },
  { on: 'feature/2012-paginacja', s: '#2012 - Testy paginacji' },
  { on: 'develop', merge: 'feature/2012-paginacja', s: "Merge branch 'feature/2012-paginacja' into develop" },
  { on: 'develop', s: '#2018 - Indeks na departures(scheduled_at, status)', who: 1 },
  { on: 'main', merge: 'develop', s: "Merge branch 'develop'", tag: 'v2.7.0', who: 1 },
  { on: 'develop', s: '#2020 - Celery: wysyłka e-maili w tle', who: 1 },
  { on: 'develop', s: '#2031 - Filtrowanie odjazdów po statusie i dacie' },
  { on: 'develop', s: '#2033 - Poprawka strefy czasowej w raportach' },
  { on: 'main', merge: 'develop', s: "Merge branch 'develop'", tag: 'v2.8.0', who: 1 },
  { on: 'feature/2047-eksport-csv', from: 'develop', s: '#2047 - Eksport opóźnień do CSV — szkic' },
  { on: 'develop', s: '#2040 - Aktualizacja Django do 5.2', who: 1 },
  { on: 'develop', s: '#2044 - Ograniczenie pól w liście przystanków', who: 1 },
  { on: 'feature/2047-eksport-csv', s: '#2047 - Filtrowanie eksportu po zakresie dat' }
]

const NOTES_LOG: LogStep[] = [
  { on: 'main', s: '[API-1] Instalacja Laravel 12 i konfiguracja Sail' },
  { on: 'main', s: '[API-3] Model wpisu, migracja i fabryka' },
  { on: 'main', s: '[API-4] Panel wpisów — lista i edycja', who: 1 },
  { on: 'main', s: '[API-7] Upload mediów do S3', who: 1 },
  { on: 'API-12-wersje-robocze', from: 'main', s: '[API-12] Wersje robocze i publikacja z datą' },
  { on: 'main', s: '[API-9] Polityki dostępu dla redaktorów', who: 1 },
  { on: 'API-12-wersje-robocze', s: '[API-12] Podgląd wersji roboczej' },
  { on: 'main', merge: 'API-12-wersje-robocze', s: "Merge branch 'API-12-wersje-robocze'" },
  { on: 'main', s: '[API-15] Mapa strony i adresy kanoniczne', who: 1 },
  { on: 'main', s: '[API-16] Cache widoków listy wpisów' },
  { on: 'main', s: '[API-18] Slugi z polskimi znakami', tag: 'v0.9.0' },
  { on: 'main', s: '[API-19] Edytor Markdown z podglądem', who: 1 },
  { on: 'API-21-walidacja', from: 'main', s: '[API-21] Testy walidacji formularza wpisu' }
]

function buildLog(
  seed: number,
  steps: LogStep[],
  authors: Author[],
  spanDays: number,
  keep: string[],
  lag: Record<string, number>,
  tags = true
): GitCommit[] {
  const rand = seeded(seed)
  const heads = new Map<string, string>()
  const commits: GitCommit[] = []
  const start = Date.now() - spanDays * DAY
  const stepMs = (spanDays * DAY - 2 * HOUR) / steps.length
  steps.forEach((step, i) => {
    const hash = hex(rand)
    const parent = heads.get(step.on) ?? (step.from ? heads.get(step.from) : undefined)
    const parents = [parent, step.merge ? heads.get(step.merge) : undefined].filter((p): p is string => Boolean(p))
    const date = new Date(start + i * stepMs + rand() * stepMs * 0.6)
    const [author, email] = authors[step.who ?? 0] || authors[0]
    commits.push({
      hash,
      parents,
      author,
      email,
      date: date.toISOString(),
      subject: step.s,
      refs: tags && step.tag ? [`tag: ${step.tag}`] : []
    })
    heads.set(step.on, hash)
  })
  const byHash = new Map(commits.map((c) => [c.hash, c]))
  for (const branch of keep) {
    const tip = heads.get(branch)
    if (!tip) continue
    byHash.get(tip)?.refs.unshift(branch)
    if (lag[branch] === undefined) continue
    let at: string | undefined = tip
    for (let n = 0; n < lag[branch] && at; n++) at = byHash.get(at)?.parents[0]
    const target = at ? byHash.get(at) : undefined
    if (target) target.refs.splice(target.refs.indexOf(branch) >= 0 ? 1 : 0, 0, `origin/${branch}`)
  }
  return commits.toReversed()
}

const file = (path: string, kind: GitFile['kind'], staged: boolean): GitFile => {
  const letter = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R', untracked: '?', conflict: 'U' }[kind]
  if (kind === 'untracked') return { path, index: '?', worktree: '?', staged: false, kind }
  return staged
    ? { path, index: letter, worktree: '.', staged, kind }
    : { path, index: '.', worktree: letter, staged, kind }
}

const diffNotesStore = new Map<string, DiffNote[]>()

function diffNotesOf(projectId: string): DiffNote[] {
  let list = diffNotesStore.get(projectId)
  if (!list) {
    list =
      projectId === 'demo-web'
        ? [
            {
              id: 'demo-n1',
              file: 'src/components/FavoritesDrawer.tsx',
              side: 'new',
              start: 39,
              end: 41,
              quote:
                "              value={stop.walkMinutes}\n              aria-label={'Dojście w minutach: ' + stop.name}\n              onChange={(e) => setWalk(stop.id, Number(e.target.value))}",
              text: 'Number(e.target.value) gives NaN for an empty field. Clamp it between 0 and 30 before it reaches the store.',
              createdAt: '2026-11-11T09:00:00.000Z'
            },
            {
              id: 'demo-n2',
              file: 'src/components/FavoritesDrawer.tsx',
              side: 'new',
              start: 12,
              end: 12,
              quote: '  // Po otwarciu fokus trafia do przycisku zamknięcia, Esc zamyka szufladę.',
              text: 'Add a test for the Escape key and for the focus on the close button.',
              createdAt: '2026-11-11T09:01:00.000Z'
            }
          ]
        : []
    diffNotesStore.set(projectId, list)
  }
  return list
}

const repos = new Map<string, Repo>()

function buildRepo(project: Project): Repo {
  if (project.id === 'demo-web') {
    return {
      status: {
        isRepo: true,
        branch: 'feature/WEB-142-ulubione',
        upstream: 'origin/feature/WEB-142-ulubione',
        ahead: 2,
        behind: 0,
        files: [
          file('src/store/favorites.ts', 'modified', true),
          file('src/api/favorites.ts', 'added', true),
          file('src/utils/time.ts', 'renamed', true),
          file('src/components/FavoritesDrawer.tsx', 'modified', false),
          file('src/components/FavoritesDrawer.module.css', 'modified', false),
          file('src/store/favorites.test.ts', 'modified', false),
          file('src/legacy/favoritesStorage.ts', 'deleted', false),
          file('README.md', 'modified', false),
          file('src/hooks/useStopCode.ts', 'untracked', false)
        ]
      },
      log: buildLog(
        142,
        WEB_LOG,
        WEB_AUTHORS,
        34,
        ['main', 'feature/WEB-142-ulubione', 'feature/WEB-147-galeria', 'fix/WEB-150-wcag-formularze'],
        { main: 0, 'feature/WEB-142-ulubione': 2, 'feature/WEB-147-galeria': 0 }
      ),
      local: ['main', 'feature/WEB-142-ulubione', 'feature/WEB-147-galeria', 'fix/WEB-150-wcag-formularze'],
      remote: [
        'origin/main',
        'origin/feature/WEB-142-ulubione',
        'origin/feature/WEB-147-galeria',
        'origin/feature/WEB-121-offline'
      ]
    }
  }
  if (project.id === 'demo-api') {
    return {
      status: {
        isRepo: true,
        branch: 'feature/2047-eksport-csv',
        upstream: 'origin/feature/2047-eksport-csv',
        ahead: 1,
        behind: 0,
        files: [
          file('requirements.txt', 'modified', true),
          file('departures/views.py', 'modified', false),
          file('departures/urls.py', 'modified', false),
          file('departures/exporters.py', 'untracked', false),
          file('departures/tests/test_export.py', 'untracked', false)
        ]
      },
      log: buildLog(2047, API_LOG, API_AUTHORS, 26, ['main', 'develop', 'feature/2047-eksport-csv'], {
        main: 0,
        develop: 0,
        'feature/2047-eksport-csv': 1
      }),
      local: ['main', 'develop', 'feature/2047-eksport-csv'],
      remote: ['origin/main', 'origin/develop', 'origin/feature/2047-eksport-csv']
    }
  }
  if (project.id === 'demo-notes') {
    return {
      status: {
        isRepo: true,
        branch: 'API-21-walidacja',
        ahead: 0,
        behind: 0,
        files: [
          file('tests/Feature/PostTest.php', 'modified', true),
          file('app/Http/Controllers/PostController.php', 'modified', false),
          file('app/Http/Requests/StorePostRequest.php', 'untracked', false)
        ]
      },
      log: buildLog(21, NOTES_LOG, NOTES_AUTHORS, 18, ['main', 'API-21-walidacja'], { main: 0 }),
      local: ['main', 'API-21-walidacja'],
      remote: ['origin/main']
    }
  }
  const steps: LogStep[] = [
    { on: 'main', s: 'chore: inicjalizacja projektu' },
    { on: 'main', s: 'feat: układ strony i nawigacja' },
    { on: 'main', s: 'feat: logowanie przez SSO' },
    { on: 'main', s: 'fix: poprawki responsywności tabeli' }
  ]
  return {
    status: { isRepo: true, branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0, files: [] },
    log: buildLog(project.name.length * 977, steps, [[USER.name, USER.email]], 9, ['main'], { main: 0 }),
    local: ['main'],
    remote: ['origin/main']
  }
}

function repoOf(projectId: string): Repo {
  let r = repos.get(projectId)
  if (!r) {
    r = buildRepo(getProject(projectId))
    repos.set(projectId, r)
  }
  return r
}

function statusShort(st: GitStatus): string[] {
  const byPath = new Map<string, [string, string]>()
  for (const f of st.files) {
    const entry = byPath.get(f.path) || [' ', ' ']
    if (f.kind === 'untracked') byPath.set(f.path, ['?', '?'])
    else if (f.staged) byPath.set(f.path, [f.index, entry[1]])
    else byPath.set(f.path, [entry[0], f.worktree])
  }
  return [...byPath].map(([path, [x, y]]) =>
    x === '?' ? `${red('??')} ${path}` : `${green(x === '.' ? ' ' : x)}${red(y === '.' ? ' ' : y)} ${path}`
  )
}

function proposal(project: Project): CommitProposal {
  const r = repoOf(project.id)
  const staged = r.status.files.filter((f) => f.staged)
  const files = staged.length ? staged : r.status.files
  const stack = stackOf(project.id)
  const template = project.config.commitTemplate || '{type}({scope}): {subject}'
  if (project.id === 'demo-web') {
    return {
      message: 'feat(ulubione): zapis ulubionych zalogowanego użytkownika na serwerze',
      template,
      templateSource: 'project',
      type: 'feat',
      scope: 'ulubione',
      reasons: [
        'typ „feat”: gałąź „feature/WEB-142-ulubione”',
        'zakres „ulubione”: wspólny katalog zmian (src/store, src/api)',
        'wzór z ustawień projektu',
        `temat z zadania WEB-142 · ${files.length} plików w poczekalni`
      ],
      alternatives: [
        'feat: zapis ulubionych zalogowanego użytkownika na serwerze',
        '#WEB-142 - Zapis ulubionych zalogowanego użytkownika na serwerze',
        'WEB-142: zapis ulubionych na serwerze i kody przystanków'
      ]
    }
  }
  if (stack === 'py') {
    return {
      message: '#2047 - Eksport opóźnień do CSV z filtrowaniem po dacie',
      template,
      templateSource: 'project',
      type: 'feat',
      scope: 'departures',
      reasons: [
        'typ „feat”: gałąź „feature/2047-eksport-csv”',
        'zakres „departures”: wspólny katalog zmian',
        'wzór z ustawień projektu',
        'numer zadania 2047 z nazwy gałęzi'
      ],
      alternatives: [
        'feat(departures): eksport opóźnień do CSV z filtrowaniem po dacie',
        'feat: eksport opóźnień do CSV z filtrowaniem po dacie'
      ]
    }
  }
  if (stack === 'php') {
    return {
      message: '[API-21] Walidacja formularza wpisu w FormRequest',
      template,
      templateSource: 'project',
      type: 'refactor',
      scope: 'http',
      reasons: [
        'typ „refactor”: zmiany w istniejącym kodzie, nowa klasa żądania',
        'zakres „http”: wspólny katalog zmian',
        'wzór z ustawień projektu',
        'numer zadania API-21 z nazwy gałęzi'
      ],
      alternatives: [
        'refactor(http): walidacja formularza wpisu w FormRequest',
        '#API-21 - Walidacja formularza wpisu w FormRequest'
      ]
    }
  }
  return {
    message: 'fix: poprawki w interfejsie',
    template: '{type}: {subject}',
    templateSource: 'history',
    type: 'fix',
    reasons: ['typ „fix”: zmiany w istniejącym kodzie', 'wzór wykryty z historii (100% ostatnich commitów)'],
    alternatives: ['Poprawki w interfejsie']
  }
}

function refine(project: Project, draft: string): string {
  const subject = draft.split('\n')[0].trim()
  const stack = stackOf(project.id)
  const body =
    stack === 'py'
      ? [
          '- akcja export w DepartureViewSet, odpowiedź strumieniowa (bez trzymania pliku w pamięci)',
          '- filtr zakresu dat ?od=&do= w strefie Europe/Warsaw',
          '- CSV z BOM i separatorem „;”, żeby arkusz pokazał polskie znaki',
          '- 6 testów: nagłówki, filtr dat, uprawnienia zespołu'
        ]
      : stack === 'php'
        ? [
            '- reguły walidacji w StorePostRequest zamiast w kontrolerze',
            '- slug unikalny w obrębie bloga',
            '- komunikaty błędów po polsku'
          ]
        : [
            '- addStop łączy linie tego samego przystanku i trzyma najwyżej 8 przystanków',
            '- ulubione zalogowanego użytkownika zapisywane przez PUT /api/favorites z opóźnieniem 600 ms',
            '- minuty do odjazdu liczone ze znaczników UTC, bez skoku przy zmianie czasu'
          ]
  return `${subject}\n\n${body.join('\n')}`
}

const WEB_FILES = [
  '.github/workflows/ci.yml',
  '.gitignore',
  'README.md',
  'eslint.config.js',
  'index.html',
  'package.json',
  'tsconfig.json',
  'vite.config.ts',
  'public/favicon.svg',
  'public/robots.txt',
  'scripts/build-sitemap.mjs',
  'src/App.tsx',
  'src/main.tsx',
  'src/api/departures.ts',
  'src/api/favorites.ts',
  'src/api/http.ts',
  'src/api/stops.ts',
  'src/components/Button.tsx',
  'src/components/DepartureRow.tsx',
  'src/components/FavoritesDrawer.module.css',
  'src/components/FavoritesDrawer.tsx',
  'src/components/Header.tsx',
  'src/components/SettingsForm.tsx',
  'src/components/StopGallery.tsx',
  'src/components/StopNotice.tsx',
  'src/components/WeatherBadge.tsx',
  'src/hooks/useFilters.test.ts',
  'src/hooks/useFilters.ts',
  'src/hooks/useStopCode.ts',
  'src/i18n/en.json',
  'src/i18n/pl.json',
  'src/pages/Board.tsx',
  'src/pages/Favorites.tsx',
  'src/pages/Lines.tsx',
  'src/pages/Settings.tsx',
  'src/pages/Stop.tsx',
  'src/store/auth.ts',
  'src/store/favorites.test.ts',
  'src/store/favorites.ts',
  'src/styles/global.css',
  'src/styles/tokens.css',
  'src/utils/time.test.ts',
  'src/utils/time.ts'
]

const API_FILES = [
  '.env.example',
  'README.md',
  'docker-compose.yml',
  'manage.py',
  'pyproject.toml',
  'requirements.txt',
  'config/__init__.py',
  'config/settings.py',
  'config/urls.py',
  'config/wsgi.py',
  'departures/__init__.py',
  'departures/exporters.py',
  'departures/filters.py',
  'departures/models.py',
  'departures/reports.py',
  'departures/serializers.py',
  'departures/urls.py',
  'departures/views.py',
  'departures/migrations/0001_initial.py',
  'departures/migrations/0006_departure_status_index.py',
  'departures/tests/__init__.py',
  'departures/tests/factories.py',
  'departures/tests/test_export.py',
  'departures/tests/test_views.py',
  'lines/models.py',
  'lines/serializers.py',
  'lines/throttling.py',
  'lines/views.py',
  'notifications/cache.py',
  'notifications/tasks.py',
  'notifications/templates/email/line_disruption.html'
]

const NOTES_FILES = [
  '.env.example',
  'README.md',
  'artisan',
  'composer.json',
  'package.json',
  'phpunit.xml',
  'app/Http/Controllers/Controller.php',
  'app/Http/Controllers/MediaController.php',
  'app/Http/Controllers/PostController.php',
  'app/Http/Requests/StorePostRequest.php',
  'app/Models/Post.php',
  'app/Models/User.php',
  'app/Policies/PostPolicy.php',
  'app/Services/MediaService.php',
  'app/Support/LegacyImport.php',
  'config/app.php',
  'config/services.php',
  'database/migrations/2026_10_02_120000_create_posts_table.php',
  'resources/js/editor.js',
  'resources/views/layouts/app.blade.php',
  'resources/views/posts/index.blade.php',
  'routes/api.php',
  'routes/web.php',
  'tests/Feature/PostTest.php',
  'tests/TestCase.php'
]

const NEXT_FILES = [
  'README.md',
  'next.config.ts',
  'package.json',
  'tsconfig.json',
  'app/layout.tsx',
  'app/page.tsx',
  'app/(panel)/przystanki/page.tsx',
  'app/(panel)/linie/page.tsx',
  'components/DataTable.tsx',
  'components/Sidebar.tsx',
  'lib/api.ts',
  'lib/auth.ts',
  'public/logo.svg'
]

function filesOf(project: Project): string[] {
  const base =
    project.id === 'demo-web'
      ? WEB_FILES
      : project.id === 'demo-api'
        ? API_FILES
        : project.id === 'demo-notes'
          ? NOTES_FILES
          : NEXT_FILES
  return [...base, ...(createdFiles.get(project.id) || [])]
}

const createdFiles = new Map<string, string[]>()
const edits = new Map<string, string>()
const mockMtimes = new Map<string, number>()

const WEB_CONTENT: Record<string, string> = {
  'package.json': `{
  "name": "transit-board",
  "version": "1.4.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite --port 5173",
    "build": "tsc -b && vite build",
    "preview": "vite preview",
    "lint": "eslint . --max-warnings 0",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "i18next": "^25.2.1",
    "react": "^19.1.0",
    "react-dom": "^19.1.0",
    "react-i18next": "^15.5.2",
    "react-router": "^7.6.0",
    "zustand": "^5.0.5"
  },
  "devDependencies": {
    "@testing-library/react": "^16.3.0",
    "@types/react": "^19.1.6",
    "@vitejs/plugin-react": "^4.5.1",
    "eslint": "^9.28.0",
    "typescript": "~5.8.3",
    "vite": "^6.3.5",
    "vitest": "^3.2.2"
  }
}
`,
  'README.md': `# transit-board

Tablica odjazdów na React 19 + Vite: najbliższe odjazdy z ulubionych przystanków, pogoda i praca bez sieci. Dane z otwartego feedu GTFS, tłumaczenia PL/EN.

## Uruchomienie

\`\`\`bash
npm install
cp .env.example .env.local
npm run dev
\`\`\`

Aplikacja wstaje na http://localhost:5173, API z \`VITE_API_URL\` (domyślnie ten sam host).

## Zmienne środowiskowe

| Zmienna | Opis |
|---|---|
| \`VITE_API_URL\` | adres API odjazdów |
| \`VITE_WEATHER_URL\` | adres otwartego API pogody |

## Sprawdzenia

\`npm run lint\`, \`npm run typecheck\`, \`npm run test\` — te same polecenia uruchamia CI (\`.github/workflows/ci.yml\`).

## Ulubione przystanki

Ulubione gościa żyją w \`localStorage\`. Po zalogowaniu są scalane z listą z serwera (\`PUT /api/favorites\`).
`,
  'src/store/favorites.ts': `import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { saveFavorites } from '../api/favorites'

export const MAX_STOPS = 8

export interface FavoriteStop {
  id: string
  name: string
  code: string
  lines: string[]
  walkMinutes: number
}

interface FavoritesState {
  stops: FavoriteStop[]
  open: boolean
  addStop: (stop: FavoriteStop) => void
  setWalk: (id: string, minutes: number) => void
  remove: (id: string) => void
  toggle: (open?: boolean) => void
}

let syncTimer: ReturnType<typeof setTimeout> | undefined

/** Ulubione zalogowanego użytkownika trafiają na serwer z opóźnieniem — seria kliknięć daje jedno żądanie. */
function scheduleSync(stops: FavoriteStop[]) {
  clearTimeout(syncTimer)
  syncTimer = setTimeout(() => void saveFavorites(stops).catch(() => undefined), 600)
}

export const useFavorites = create<FavoritesState>()(
  persist(
    (set) => ({
      stops: [],
      open: false,
      addStop: (stop) =>
        set((state) => {
          const existing = state.stops.find((s) => s.id === stop.id)
          const stops = existing
            ? state.stops.map((s) => (s.id === stop.id ? { ...s, lines: [...new Set([...s.lines, ...stop.lines])] } : s))
            : [...state.stops, stop].slice(-MAX_STOPS)
          scheduleSync(stops)
          return { stops, open: true }
        }),
      setWalk: (id, minutes) =>
        set((state) => {
          const stops = state.stops.map((s) => (s.id === id ? { ...s, walkMinutes: Math.max(0, Math.min(minutes, 30)) } : s))
          scheduleSync(stops)
          return { stops }
        }),
      remove: (id) =>
        set((state) => {
          const stops = state.stops.filter((s) => s.id !== id)
          scheduleSync(stops)
          return { stops }
        }),
      toggle: (open) => set((state) => ({ open: open ?? !state.open }))
    }),
    { name: 'tablica.ulubione', partialize: (state) => ({ stops: state.stops }) }
  )
)
`,
  'src/api/favorites.ts': `import { http } from './http'
import type { FavoriteStop } from '../store/favorites'

export interface StopMatch {
  id: string
  name: string
  code: string
  lines: string[]
}

/** Ulubione zalogowanego użytkownika — serwer przechowuje tylko identyfikatory, linie i czas dojścia. */
export const saveFavorites = (stops: FavoriteStop[]) =>
  http.put<{ stops: FavoriteStop[] }>('/api/favorites', { stops: stops.map(({ id, lines, walkMinutes }) => ({ id, lines, walkMinutes })) })

export const loadFavorites = () => http.get<{ stops: FavoriteStop[] }>('/api/favorites')

export const lookupStop = (code: string) => http.post<StopMatch>('/api/stops/lookup', { code: code.trim() })
`,
  'src/api/http.ts': `const BASE = import.meta.env.VITE_API_URL ?? ''

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}

async function request<T>(method: string, path: string, body?: unknown, attempt = 0): Promise<T> {
  const response = await fetch(BASE + path, {
    method,
    credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  })
  // Bramka zwraca czasem 502 w trakcie wdrożenia — jedna ponowna próba wystarcza.
  if (response.status === 502 && attempt < 1) return request<T>(method, path, body, attempt + 1)
  if (!response.ok) throw new HttpError(response.status, (await response.text()) || response.statusText)
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T)
}

export const http = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path)
}
`,
  'src/hooks/useStopCode.ts': `import { useState, type FormEvent } from 'react'
import { lookupStop } from '../api/favorites'
import { HttpError } from '../api/http'
import { useFavorites } from '../store/favorites'

export function useStopCode() {
  const addStop = useFavorites((s) => s.addStop)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!code.trim()) return
    setBusy(true)
    setError(undefined)
    try {
      const stop = await lookupStop(code)
      addStop({ ...stop, walkMinutes: 5 })
      setCode('')
    } catch (e) {
      setError(e instanceof HttpError && e.status === 404 ? 'Nie ma przystanku o takim kodzie.' : 'Nie udało się sprawdzić kodu. Spróbuj ponownie.')
    } finally {
      setBusy(false)
    }
  }

  return { code, setCode, busy, error, submit }
}
`,
  'src/utils/time.ts': `const relative = new Intl.RelativeTimeFormat('pl', { numeric: 'auto' })

export const formatIn = (minutes: number): string => (minutes < 1 ? 'teraz' : relative.format(minutes, 'minute'))

/** Minuty do odjazdu liczone ze znaczników czasu UTC, więc zmiana czasu na zimowy nie dodaje ani nie zabiera godziny. */
export function minutesUntil(departure: string, now: Date = new Date()): number {
  return Math.max(0, Math.round((Date.parse(departure) - now.getTime()) / 60_000))
}

/** Odjazdy, na które da się zdążyć: czas dojścia do przystanku odjęty od minut do odjazdu. */
export function reachable<T extends { departure: string }>(list: T[], walkMinutes: number, now?: Date): T[] {
  return list.filter((d) => minutesUntil(d.departure, now) >= walkMinutes)
}
`,
  'src/store/favorites.test.ts': `import { beforeEach, describe, expect, it, vi } from 'vitest'
import { minutesUntil } from '../utils/time'
import { MAX_STOPS, useFavorites } from './favorites'

vi.mock('../api/favorites', () => ({ saveFavorites: vi.fn(() => Promise.resolve({ stops: [] })) }))

const rynek = { id: 's-101', name: 'Rynek', code: '1042', lines: ['4'], walkMinutes: 3 }
const dworzec = { id: 's-207', name: 'Dworzec Główny', code: '2210', lines: ['8', '12'], walkMinutes: 9 }

describe('ulubione', () => {
  beforeEach(() => useFavorites.setState({ stops: [] }))

  it('łączy linie tego samego przystanku', () => {
    useFavorites.getState().addStop(rynek)
    useFavorites.getState().addStop({ ...rynek, lines: ['11'] })
    expect(useFavorites.getState().stops).toHaveLength(1)
    expect(useFavorites.getState().stops[0].lines).toEqual(['4', '11'])
  })

  it('trzyma najwyżej MAX_STOPS przystanków', () => {
    for (let i = 0; i < MAX_STOPS + 2; i++) useFavorites.getState().addStop({ ...dworzec, id: 's-' + i })
    expect(useFavorites.getState().stops).toHaveLength(MAX_STOPS)
  })

  it('liczy minuty do odjazdu w noc zmiany czasu', () => {
    const now = new Date('2026-10-25T00:50:00Z')
    expect(minutesUntil('2026-10-25T01:02:00Z', now)).toBe(12)
  })

  it('usuwa przystanek z listy', () => {
    useFavorites.getState().addStop(rynek)
    useFavorites.getState().remove(rynek.id)
    expect(useFavorites.getState().stops).toEqual([])
  })
})
`,
  'src/components/FavoritesDrawer.tsx': `import { useEffect, useRef } from 'react'
import { useStopCode } from '../hooks/useStopCode'
import { MAX_STOPS, useFavorites } from '../store/favorites'
import { Button } from './Button'
import styles from './FavoritesDrawer.module.css'

export function FavoritesDrawer() {
  const { stops, open, toggle, setWalk, remove } = useFavorites()
  const code = useStopCode()
  const closeRef = useRef<HTMLButtonElement>(null)

  // Po otwarciu fokus trafia do przycisku zamknięcia, Esc zamyka szufladę.
  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && toggle(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, toggle])

  if (!open) return null
  return (
    <aside className={styles.drawer} role="dialog" aria-modal="true" aria-labelledby="favorites-title">
      <header className={styles.head}>
        <h2 id="favorites-title">Ulubione przystanki ({stops.length})</h2>
        <button ref={closeRef} className={styles.close} onClick={() => toggle(false)} aria-label="Zamknij ulubione">
          ×
        </button>
      </header>
      <ul className={styles.list}>
        {stops.map((stop) => (
          <li key={stop.id} className={styles.item}>
            <span className={styles.code}>{stop.code}</span>
            <span className={styles.name}>{stop.name}</span>
            <input
              type="number"
              min={0}
              max={30}
              value={stop.walkMinutes}
              aria-label={'Dojście w minutach: ' + stop.name}
              onChange={(e) => setWalk(stop.id, Number(e.target.value))}
            />
            <span>{stop.lines.join(', ')}</span>
            <button className={styles.remove} onClick={() => remove(stop.id)} aria-label={'Usuń ' + stop.name}>
              Usuń
            </button>
          </li>
        ))}
      </ul>
      <form className={styles.lookup} onSubmit={code.submit}>
        <label htmlFor="stop-code">Kod przystanku</label>
        <input id="stop-code" inputMode="numeric" value={code.code} onChange={(e) => code.setCode(e.target.value)} aria-describedby="stop-code-error" />
        <Button type="submit" variant="secondary" disabled={code.busy || stops.length >= MAX_STOPS}>
          Dodaj
        </Button>
        {code.error && (
          <p id="stop-code-error" role="alert" className={styles.error}>
            {code.error}
          </p>
        )}
      </form>
      <footer className={styles.foot}>
        <strong>
          {stops.length} z {MAX_STOPS} przystanków
        </strong>
        <Button href="/">Pokaż tablicę</Button>
      </footer>
    </aside>
  )
}
`,
  'src/components/FavoritesDrawer.module.css': `.drawer {
  position: fixed;
  inset: 0 0 0 auto;
  width: min(420px, 100vw);
  display: flex;
  flex-direction: column;
  background: var(--surface);
  box-shadow: var(--shadow-lg);
  animation: slide-in 180ms ease-out;
}

.head,
.foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border);
}

.list {
  flex: 1;
  overflow: auto;
  padding: 8px 20px;
}

.item {
  display: grid;
  grid-template-columns: 48px 1fr 64px auto auto;
  gap: 12px;
  align-items: center;
  padding: 10px 0;
}

.code {
  font-variant-numeric: tabular-nums;
  color: var(--muted);
}

.lookup {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 8px;
  padding: 12px 20px;
}

.lookup label {
  grid-column: 1 / -1;
  font-weight: 600;
}

.error {
  grid-column: 1 / -1;
  color: var(--danger);
}

@keyframes slide-in {
  from {
    transform: translateX(100%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .drawer {
    animation: none;
  }
}
`,
  'src/components/SettingsForm.tsx': `import { useState } from 'react'
import { Button } from './Button'
import styles from './SettingsForm.module.css'

export function SettingsForm({ onSubmit }: { onSubmit: (data: FormData) => Promise<void> }) {
  const [busy, setBusy] = useState(false)

  return (
    <form
      className={styles.form}
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        setBusy(true)
        try {
          await onSubmit(new FormData(e.currentTarget))
        } finally {
          setBusy(false)
        }
      }}
    >
      <h2>Ustawienia tablicy</h2>
      <div className={styles.field}>
        <label htmlFor="title">Nazwa tablicy</label>
        <input id="title" name="title" required />
      </div>
      <div className={styles.field}>
        <label htmlFor="city">Miasto</label>
        <input id="city" name="city" autoComplete="address-level2" required />
      </div>
      <div className={styles.field}>
        <input name="stopCode" placeholder="Kod przystanku" />
      </div>
      <div className={styles.field}>
        <input name="radius" placeholder="Promień wyszukiwania (m)" />
      </div>
      <div className={styles.actions}>
        <Button variant="secondary" href="/">Wróć</Button>
        <Button type="submit" disabled={busy}>Zapisz ustawienia</Button>
      </div>
    </form>
  )
}
`,
  'src/components/StopNotice.tsx': `import type { Stop } from '../api/stops'

/** Komunikat o utrudnieniach przychodzi z API jako HTML. */
export function StopNotice({ stop }: { stop: Stop }) {
  return (
    <section aria-labelledby="utrudnienia">
      <h2 id="utrudnienia">Utrudnienia</h2>
      <div dangerouslySetInnerHTML={{ __html: stop.noticeHtml }} />
    </section>
  )
}
`,
  'src/legacy/favoritesStorage.ts': `// Stary zapis ulubionych sprzed przejścia na zustand. Do usunięcia po migracji klucza.
const KEY = 'favorites'

export function loadLegacyFavorites(): Array<{ id: string; lines: string[] }> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]')
  } catch {
    return []
  }
}

export function clearLegacyFavorites() {
  localStorage.removeItem(KEY)
}
`,
  'src/App.tsx': `import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import { FavoritesDrawer } from './components/FavoritesDrawer'
import { Header } from './components/Header'

const Board = lazy(() => import('./pages/Board'))
const Stop = lazy(() => import('./pages/Stop'))
const Lines = lazy(() => import('./pages/Lines'))
const Settings = lazy(() => import('./pages/Settings'))

export function App() {
  return (
    <>
      <Header />
      <main id="tresc">
        <Suspense fallback={<p className="loading">Ładowanie…</p>}>
          <Routes>
            <Route path="/" element={<Board />} />
            <Route path="/przystanek/:code" element={<Stop />} />
            <Route path="/linie" element={<Lines />} />
            <Route path="/ustawienia" element={<Settings />} />
          </Routes>
        </Suspense>
      </main>
      <FavoritesDrawer />
    </>
  )
}
`,
  'vite.config.ts': `import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:8000' } },
  test: { environment: 'jsdom', setupFiles: ['./src/test/setup.ts'] }
})
`,
  '.github/workflows/ci.yml': `name: CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck
      - run: npm run test
`
}

const WEB_ORIGINAL: Record<string, string> = {
  'src/store/favorites.ts': `import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface FavoriteStop {
  id: string
  name: string
  code: string
  lines: string[]
  walkMinutes: number
}

interface FavoritesState {
  stops: FavoriteStop[]
  open: boolean
  addStop: (stop: FavoriteStop) => void
  setWalk: (id: string, minutes: number) => void
  remove: (id: string) => void
  toggle: (open?: boolean) => void
}

export const useFavorites = create<FavoritesState>()(
  persist(
    (set) => ({
      stops: [],
      open: false,
      addStop: (stop) =>
        set((state) => {
          const stops = [...state.stops, stop]
          return { stops, open: true }
        }),
      setWalk: (id, minutes) =>
        set((state) => ({ stops: state.stops.map((s) => (s.id === id ? { ...s, walkMinutes: minutes } : s)) })),
      remove: (id) => set((state) => ({ stops: state.stops.filter((s) => s.id !== id) })),
      toggle: (open) => set((state) => ({ open: open ?? !state.open }))
    }),
    { name: 'tablica.ulubione' }
  )
)
`,
  'src/components/FavoritesDrawer.tsx': `import { useFavorites } from '../store/favorites'
import { Button } from './Button'
import styles from './FavoritesDrawer.module.css'

export function FavoritesDrawer() {
  const { stops, open, toggle, setWalk, remove } = useFavorites()

  if (!open) return null
  return (
    <aside className={styles.drawer}>
      <header className={styles.head}>
        <h2>Ulubione przystanki ({stops.length})</h2>
        <button className={styles.close} onClick={() => toggle(false)}>
          ×
        </button>
      </header>
      <ul className={styles.list}>
        {stops.map((stop) => (
          <li key={stop.id} className={styles.item}>
            <span className={styles.code}>{stop.code}</span>
            <span className={styles.name}>{stop.name}</span>
            <input type="number" min={0} value={stop.walkMinutes} onChange={(e) => setWalk(stop.id, Number(e.target.value))} />
            <span>{stop.lines.join(', ')}</span>
            <button className={styles.remove} onClick={() => remove(stop.id)}>
              Usuń
            </button>
          </li>
        ))}
      </ul>
      <footer className={styles.foot}>
        <strong>Przystanków: {stops.length}</strong>
        <Button href="/">Pokaż tablicę</Button>
      </footer>
    </aside>
  )
}
`,
  'src/utils/time.ts': `const relative = new Intl.RelativeTimeFormat('pl', { numeric: 'auto' })

export const formatIn = (minutes: number): string => (minutes < 1 ? 'teraz' : relative.format(minutes, 'minute'))

export function minutesUntil(departure: string, now: Date = new Date()): number {
  const [hours, minutes] = departure.slice(11, 16).split(':').map(Number)
  return hours * 60 + minutes - (now.getHours() * 60 + now.getMinutes())
}
`
}

const API_CONTENT: Record<string, string> = {
  'departures/views.py': String.raw`from django.http import StreamingHttpResponse
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticatedOrReadOnly
from rest_framework.response import Response

from .exporters import rows_as_csv
from .filters import DepartureFilter
from .models import Departure
from .serializers import DepartureSerializer


class DepartureViewSet(viewsets.ReadOnlyModelViewSet):
    """Odjazdy z przystanków; eksport tylko dla zespołu."""

    serializer_class = DepartureSerializer
    permission_classes = [IsAuthenticatedOrReadOnly]
    filter_backends = [DjangoFilterBackend]
    filterset_class = DepartureFilter

    def get_queryset(self):
        return Departure.objects.select_related("stop", "line")

    @action(detail=False, methods=["get"], url_path="export")
    def export(self, request):
        """CSV strumieniowo — duże eksporty nie trzymają całego pliku w pamięci."""
        if not request.user.is_staff:
            return Response(status=status.HTTP_403_FORBIDDEN)
        departures = self.filter_queryset(self.get_queryset()).order_by("-scheduled_at")
        response = StreamingHttpResponse(rows_as_csv(departures.iterator(chunk_size=500)), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="opoznienia.csv"'
        return response
`,
  'departures/exporters.py': String.raw`import csv
from io import StringIO

HEADER = ["Linia", "Przystanek", "Planowo", "Rzeczywiście", "Opóźnienie (min)"]


def _line(values):
    buffer = StringIO()
    csv.writer(buffer, delimiter=";").writerow(values)
    return buffer.getvalue()


def rows_as_csv(departures):
    """Nagłówek z BOM, żeby arkusz poprawnie pokazał polskie znaki."""
    yield "﻿" + _line(HEADER)
    for departure in departures:
        yield _line(
            [
                departure.line.number,
                departure.stop.name,
                departure.scheduled_at.strftime("%Y-%m-%d %H:%M"),
                departure.actual_at.strftime("%Y-%m-%d %H:%M") if departure.actual_at else "",
                departure.delay_minutes,
            ]
        )
`,
  'departures/models.py': String.raw`from django.db import models


class Stop(models.Model):
    code = models.CharField(max_length=8, unique=True)
    name = models.CharField(max_length=120)
    lat = models.FloatField()
    lon = models.FloatField()

    def __str__(self):
        return f"{self.name} ({self.code})"


class Departure(models.Model):
    class Status(models.TextChoices):
        SCHEDULED = "scheduled", "Planowy"
        ON_TIME = "on_time", "Punktualny"
        DELAYED = "delayed", "Opóźniony"
        CANCELLED = "cancelled", "Odwołany"

    line = models.ForeignKey("lines.Line", on_delete=models.PROTECT, related_name="departures")
    stop = models.ForeignKey(Stop, on_delete=models.CASCADE, related_name="departures")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.SCHEDULED)
    scheduled_at = models.DateTimeField(db_index=True)
    actual_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["scheduled_at"]
        indexes = [models.Index(fields=["scheduled_at", "status"])]

    @property
    def delay_minutes(self) -> int:
        if self.actual_at is None:
            return 0
        return round((self.actual_at - self.scheduled_at).total_seconds() / 60)
`,
  'departures/tests/test_export.py': String.raw`from datetime import datetime, timezone

from django.urls import reverse
from rest_framework.test import APITestCase

from departures.tests.factories import DepartureFactory, StaffFactory, UserFactory


class DepartureExportTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(StaffFactory())

    def read(self, response):
        return b"".join(response.streaming_content).decode("utf-8-sig").splitlines()

    def test_eksport_zwraca_csv_z_naglowkiem(self):
        DepartureFactory.create_batch(3)
        response = self.client.get(reverse("departure-export"))
        self.assertEqual(response["Content-Type"], "text/csv; charset=utf-8")
        lines = self.read(response)
        self.assertEqual(lines[0], "Linia;Przystanek;Planowo;Rzeczywiście;Opóźnienie (min)")
        self.assertEqual(len(lines), 4)

    def test_filtr_zakresu_dat(self):
        DepartureFactory(scheduled_at=datetime(2026, 9, 30, tzinfo=timezone.utc))
        DepartureFactory(scheduled_at=datetime(2026, 10, 15, tzinfo=timezone.utc))
        response = self.client.get(reverse("departure-export"), {"od": "2026-10-01", "do": "2026-10-31"})
        self.assertEqual(len(self.read(response)), 2)

    def test_uzytkownik_spoza_zespolu_nie_ma_dostepu(self):
        self.client.force_authenticate(UserFactory())
        response = self.client.get(reverse("departure-export"))
        self.assertEqual(response.status_code, 403)
`,
  'config/settings.py': String.raw`from pathlib import Path

import environ

BASE_DIR = Path(__file__).resolve().parent.parent

env = environ.Env()
environ.Env.read_env(BASE_DIR / ".env")

SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = True
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=["localhost"])

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "rest_framework",
    "django_filters",
    "corsheaders",
    "departures",
    "lines",
    "notifications",
]

DATABASES = {"default": env.db("DATABASE_URL", default="postgres://localhost/transit")}

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework_simplejwt.authentication.JWTAuthentication"],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.CursorPagination",
    "PAGE_SIZE": 50,
}

CORS_ALLOW_ALL_ORIGINS = True
LANGUAGE_CODE = "pl"
TIME_ZONE = "Europe/Warsaw"
USE_TZ = True
`,
  'requirements.txt': `Django==5.2.7
djangorestframework==3.16.1
djangorestframework-simplejwt==5.5.1
django-filter==25.1
django-environ==0.12.0
django-cors-headers==4.7.0
celery==5.5.3
psycopg[binary]==3.2.10
requests==2.32.5
`,
  'README.md': `# api-django

API odjazdów (Django REST Framework): przystanki, linie, odjazdy i powiadomienia o utrudnieniach. Dane z otwartego feedu GTFS.

## Uruchomienie

\`\`\`bash
docker compose up -d db redis
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver
\`\`\`

Testy: \`python manage.py test\`, lint: \`ruff check .\`.
`
}

const API_ORIGINAL: Record<string, string> = {
  'departures/views.py': String.raw`from rest_framework import viewsets
from rest_framework.permissions import IsAuthenticatedOrReadOnly

from .models import Departure
from .serializers import DepartureSerializer


class DepartureViewSet(viewsets.ReadOnlyModelViewSet):
    """Odjazdy z przystanków; eksport tylko dla zespołu."""

    serializer_class = DepartureSerializer
    permission_classes = [IsAuthenticatedOrReadOnly]

    def get_queryset(self):
        return Departure.objects.select_related("stop", "line")
`
}

const NOTES_CONTENT: Record<string, string> = {
  'app/Http/Controllers/PostController.php': String.raw`<?php

namespace App\Http\Controllers;

use App\Http\Requests\StorePostRequest;
use App\Models\Post;
use Illuminate\Http\RedirectResponse;
use Illuminate\View\View;

class PostController extends Controller
{
    public function index(): View
    {
        $posts = Post::query()
            ->with('author')
            ->latest('published_at')
            ->paginate(20);

        return view('posts.index', compact('posts'));
    }

    public function store(StorePostRequest $request): RedirectResponse
    {
        $post = $request->user()->posts()->create($request->validated());

        return redirect()
            ->route('posts.edit', $post)
            ->with('status', 'Wpis zapisany jako wersja robocza.');
    }

    public function publish(Post $post): RedirectResponse
    {
        $this->authorize('publish', $post);
        $post->update(['published_at' => now()]);

        return back()->with('status', 'Wpis opublikowany.');
    }
}
`,
  'app/Http/Requests/StorePostRequest.php': String.raw`<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StorePostRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()->can('create', \App\Models\Post::class);
    }

    public function rules(): array
    {
        return [
            'title' => ['required', 'string', 'max:160'],
            'slug' => ['nullable', 'alpha_dash', Rule::unique('posts')->where('blog_id', $this->user()->blog_id)],
            'body' => ['required', 'string'],
            'published_at' => ['nullable', 'date', 'after:now'],
        ];
    }

    public function messages(): array
    {
        return [
            'title.required' => 'Wpis musi mieć tytuł.',
            'slug.unique' => 'Ten adres jest już zajęty w tym blogu.',
        ];
    }
}
`,
  'tests/Feature/PostTest.php': String.raw`<?php

use App\Models\Post;
use App\Models\User;

it('redaktor może utworzyć wpis', function () {
    $editor = User::factory()->editor()->create();

    $this->actingAs($editor)
        ->post(route('posts.store'), ['title' => 'Jesienna wyprzedaż', 'body' => 'Treść'])
        ->assertRedirect();

    expect(Post::first()->slug)->toBe('jesienna-wyprzedaz');
});

it('tytuł jest wymagany', function () {
    $this->actingAs(User::factory()->editor()->create())
        ->post(route('posts.store'), ['body' => 'Treść'])
        ->assertSessionHasErrors(['title' => 'Wpis musi mieć tytuł.']);
});

it('gość nie może publikować', function () {
    $post = Post::factory()->create();

    $this->post(route('posts.publish', $post))->assertRedirect(route('login'));
});
`,
  'routes/web.php': String.raw`<?php

use App\Http\Controllers\MediaController;
use App\Http\Controllers\PostController;
use Illuminate\Support\Facades\Route;

Route::middleware('auth')->group(function () {
    Route::resource('posts', PostController::class)->except('show');
    Route::post('posts/{post}/publish', [PostController::class, 'publish'])->name('posts.publish');
    Route::post('media', [MediaController::class, 'store'])->name('media.store');
});
`,
  'composer.json': `{
    "name": "annanowak/notes-api",
    "type": "project",
    "require": {
        "php": "^8.3",
        "laravel/framework": "^12.0",
        "league/flysystem-aws-s3-v3": "^3.29"
    },
    "require-dev": {
        "laravel/pint": "^1.24",
        "pestphp/pest": "^3.8",
        "pestphp/pest-plugin-laravel": "^3.2"
    },
    "scripts": {
        "test": "php artisan test"
    }
}
`,
  'resources/views/posts/index.blade.php': `@extends('layouts.app')

@section('content')
    <h1>Wpisy</h1>
    <a href="{{ route('posts.create') }}" class="btn">Nowy wpis</a>
    <table class="table">
        <thead>
            <tr><th>Tytuł</th><th>Autor</th><th>Publikacja</th></tr>
        </thead>
        <tbody>
            @foreach ($posts as $post)
                <tr>
                    <td><a href="{{ route('posts.edit', $post) }}">{{ $post->title }}</a></td>
                    <td>{{ $post->author->name }}</td>
                    <td>{{ $post->published_at?->format('d.m.Y H:i') ?? 'wersja robocza' }}</td>
                </tr>
            @endforeach
        </tbody>
    </table>
    {{ $posts->links() }}
@endsection
`
}

const NOTES_ORIGINAL: Record<string, string> = {
  'app/Http/Controllers/PostController.php': String.raw`<?php

namespace App\Http\Controllers;

use App\Models\Post;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\View\View;

class PostController extends Controller
{
    public function index(): View
    {
        $posts = Post::query()
            ->with('author')
            ->latest('published_at')
            ->paginate(20);

        return view('posts.index', compact('posts'));
    }

    public function store(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'title' => 'required|max:160',
            'body' => 'required',
        ]);

        $post = $request->user()->posts()->create($data);

        return redirect()->route('posts.edit', $post);
    }

    public function publish(Post $post): RedirectResponse
    {
        $this->authorize('publish', $post);
        $post->update(['published_at' => now()]);

        return back()->with('status', 'Wpis opublikowany.');
    }
}
`
}

const CONTENT: Record<string, Record<string, string>> = {
  'demo-web': WEB_CONTENT,
  'demo-api': API_CONTENT,
  'demo-notes': NOTES_CONTENT
}
const ORIGINAL: Record<string, Record<string, string>> = {
  'demo-web': WEB_ORIGINAL,
  'demo-api': API_ORIGINAL,
  'demo-notes': NOTES_ORIGINAL
}

const pascal = (name: string): string =>
  name.replace(/(^|[-_.\s])(\w)/g, (_m, _s, c: string) => c.toUpperCase()).replace(/[^\w]/g, '')

function stub(path: string, project: Project): string {
  const name = basename(path).replace(/\.(test|spec|module)?\.?[^.]+$/, '')
  const Name = pascal(name) || 'Modul'
  const ext = path.split('.').pop() || ''
  if (ext === 'tsx' || ext === 'jsx') {
    return `import styles from './${Name}.module.css'\n\nexport function ${Name}() {\n  return (\n    <section className={styles.root} aria-label="${name}">\n      <h2>${name}</h2>\n    </section>\n  )\n}\n\nexport default ${Name}\n`
  }
  if (ext === 'ts' || ext === 'js' || ext === 'mjs') {
    if (/\.test\./.test(path))
      return `import { describe, expect, it } from 'vitest'\nimport { ${name} } from './${name}'\n\ndescribe('${name}', () => {\n  it('działa dla pustych danych', () => {\n    expect(${name}()).toBeDefined()\n  })\n})\n`
    return `import { http } from '../api/http'\n\nexport interface ${Name} {\n  id: string\n  updatedAt: string\n}\n\nexport const list${Name} = () => http.get<${Name}[]>('/api/${slug(name)}')\n\nexport const get${Name} = (id: string) => http.get<${Name}>('/api/${slug(name)}/' + id)\n`
  }
  if (ext === 'css')
    return `:root {\n  --surface: #ffffff;\n  --border: #e4e4e7;\n  --accent: #2563eb;\n  --danger: #b42318;\n  --ok: #067647;\n  --shadow-lg: 0 20px 40px rgba(0, 0, 0, 0.12);\n}\n\nbody {\n  margin: 0;\n  font-family: Inter, system-ui, sans-serif;\n  color: #18181b;\n}\n`
  if (ext === 'json')
    return `{\n  "ulubione": "Ulubione przystanki",\n  "tablica": "Pokaż tablicę",\n  "odjazdy": "Odjazdy",\n  "kod_przystanku": "Kod przystanku"\n}\n`
  if (ext === 'md') return `# ${project.name}\n\nOpis w przygotowaniu.\n`
  if (ext === 'py') {
    if (name.startsWith('test'))
      return `from django.test import TestCase\n\n\nclass ${Name}Tests(TestCase):\n    def test_lista_wymaga_logowania(self):\n        response = self.client.get("/api/${name.replace('test_', '')}/")\n        self.assertEqual(response.status_code, 401)\n`
    if (name === '__init__') return ''
    return `from rest_framework import serializers\n\nfrom .models import ${Name}\n\n\nclass ${Name}Serializer(serializers.ModelSerializer):\n    class Meta:\n        model = ${Name}\n        fields = ["id", "created_at"]\n`
  }
  if (ext === 'php')
    return `<?php\n\nnamespace App;\n\nclass ${Name}\n{\n    public function __construct()\n    {\n        //\n    }\n}\n`
  if (ext === 'yml' || ext === 'yaml')
    return `services:\n  db:\n    image: postgres:17\n    environment:\n      POSTGRES_DB: transit\n      POSTGRES_PASSWORD: transit\n    ports: ["5432:5432"]\n  redis:\n    image: redis:7\n`
  if (ext === 'html')
    return `<!doctype html>\n<html lang="pl">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>Tablica odjazdów</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.tsx"></script>\n  </body>\n</html>\n`
  if (ext === 'svg')
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#2563EB"/><circle cx="16" cy="16" r="7" fill="#fff"/></svg>\n`
  if (ext === 'toml')
    return `[project]\nname = "${project.name}"\nrequires-python = ">=3.12"\n\n[tool.ruff]\nline-length = 120\nselect = ["E", "F", "I", "UP", "DJ"]\n`
  if (ext === 'txt') return `User-agent: *\nAllow: /\nSitemap: https://transit-board.example.org/sitemap.xml\n`
  return `# ${path}\n`
}

function contentOf(project: Project, path: string): string {
  return edits.get(`${project.id}:${path}`) ?? CONTENT[project.id]?.[path] ?? stub(path, project)
}

function originalOf(project: Project, path: string): string {
  const known = ORIGINAL[project.id]?.[path]
  if (known) return known
  const lines = contentOf(project, path).split('\n')
  return lines.filter((line, i) => !(line.trim() && i % 7 === 4)).join('\n')
}

function commitFilesOf(projectId: string, hash: string): CommitFile[] {
  const at = repoOf(projectId).log.findIndex((c) => c.hash === hash)
  const all = filesOf(getProject(projectId))
  const picked = new Set([0, 1, 2].map((i) => all[(Math.max(at, 0) * 3 + i * 5) % all.length]))
  return [...picked].map((path, i) => ({ path, kind: i === 1 ? 'added' : 'modified' }))
}

function buildTree(paths: string[], kinds: Map<string, string>): FileNode[] {
  const top: FileNode[] = []
  const dirs = new Map<string, FileNode>()
  for (const p of [...paths].toSorted()) {
    const parts = p.split('/')
    let level = top
    let acc = ''
    parts.forEach((part, i) => {
      acc = acc ? `${acc}/${part}` : part
      if (i === parts.length - 1) {
        level.push({ name: part, path: acc, dir: false, git: kinds.get(acc) })
        return
      }
      let node = dirs.get(acc)
      if (!node) {
        node = { name: part, path: acc, dir: true, children: [] }
        dirs.set(acc, node)
        level.push(node)
      }
      level = node.children || []
    })
  }
  const sort = (nodes: FileNode[]) => {
    nodes.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1))
    for (const n of nodes) if (n.children) sort(n.children)
  }
  sort(top)
  return top
}

const ALL_TARGETS: SkillTarget[] = ['claude', 'codex', 'cursor', 'gemini', 'opencode', 'windsurf', 'copilot']
const SKILLS_REPO = `${DATA_DIR}/agent-skills`

const SKILL_SOURCE: Array<[name: string, title: string, category: string, tags: string[], description: string]> = [
  [
    'task',
    'Prowadzenie zadania',
    'workflow',
    ['tracker', 'git', 'planning', 'handoff'],
    'Prowadzi zadanie od zgłoszenia w trackerze (Redmine, Jira, GitHub, GitLab, Linear) albo zwykłego opisu: analiza, akceptacja, gałąź, wdrożenie etapami, sprawdzenia i lokalny commit dopiero po „ok”. Stan pracy trzyma w STATE.md, więc każdy agent może ją przejąć.'
  ],
  [
    'commit',
    'Commit w stylu projektu',
    'workflow',
    ['git', 'commit', 'conventions'],
    'Proponuje wiadomość commita w konwencji projektu (z .tasks/workflow.md albo z git log), pokazuje dokładną listę plików i commituje dopiero po wyraźnej zgodzie. Nigdy nie dopisuje Co-Authored-By ani „Generated with”, nie robi push ani amend bez prośby.'
  ],
  [
    'review',
    'Przegląd przed commitem',
    'quality',
    ['review', 'diff', 'bugs', 'conventions'],
    'Przegląda własne niezacommitowane zmiany albo różnice gałęzi: błędy, pominięte przypadki, wpadki bezpieczeństwa, kod debugowy, łamanie konwencji i brakujące testy. Wyniki od najpoważniejszych, każdy z plik:linia i konkretną poprawką.'
  ],
  [
    'debug',
    'Szukanie przyczyny błędu',
    'quality',
    ['bugs', 'debugging', 'bisect', 'regression'],
    'Najpierw odtwarza błąd, zawęża go logami, bisekcją albo minimalnym przypadkiem i potwierdza przyczynę dowodem — dopiero potem robi najmniejszą poprawkę i sprawdza ją tym samym odtworzeniem.'
  ],
  [
    'test-loop',
    'Pętla testów',
    'quality',
    ['tests', 'lint', 'ci', 'logs'],
    'Uruchamia tylko sprawdzenia dotknięte zmianą (lint, typy, powiązane testy), poprawia błędy w najwyżej 3 próbach i raportuje zwięzłe podsumowania zamiast całych logów. Nigdy nie osłabia testów, żeby przeszły.'
  ],
  [
    'handoff',
    'Przekazanie i wznowienie',
    'workflow',
    ['state', 'resume', 'context', 'multi-agent'],
    'Zapisuje albo odtwarza stan pracy w STATE.md, żeby inny agent albo nowa sesja (po /clear, kompaktowaniu czy limicie) mogła kontynuować bez transkryptu rozmowy.'
  ],
  [
    'orchestrate',
    'Równoległe subagenty',
    'workflow',
    ['subagents', 'parallel', 'planning', 'worktrees'],
    'Dzieli dużą pracę na niezależne części i uruchamia je równolegle w subagentach z samodzielnymi opisami i jasnym podziałem plików, żeby nigdy nie edytowały tych samych miejsc — potem scala i weryfikuje wyniki.'
  ],
  [
    'estimate',
    'Szacowanie zadania',
    'workflow',
    ['estimate', 'planning', 'risks'],
    'Szacuje zadanie bez zmiany kodu: rozbicie na części z godzinami (optymistycznie, realnie, pesymistycznie), suma PERT z zakresem, założenia, ryzyka i pytania gotowe do wysłania zespołowi albo PM-owi.'
  ],
  [
    'project-docs',
    'Dokumentacja projektu',
    'docs',
    ['documentation', 'agents-md', 'claude-md', 'architecture'],
    'Tworzy albo odświeża folder .docs/ (przegląd, architektura, moduły, przepływ danych, uruchamianie i testy, decyzje) oraz krótkie AGENTS.md i CLAUDE.md, które do niego odsyłają — agenci czytają wiedzę o projekcie tylko wtedy, gdy jej potrzebują.'
  ],
  [
    'security-audit',
    'Audyt bezpieczeństwa',
    'audit',
    ['security', 'secrets', 'dependencies', 'owasp'],
    'Sprawdza kod albo bieżące zmiany: wycieki sekretów, podatne zależności (npm, composer, pip — natywne narzędzia albo baza OSV) i groźne wzorce: wstrzyknięcia, XSS, niebezpieczna deserializacja, path traversal, SSRF, brak autoryzacji. Tylko odczyt.'
  ],
  [
    'wcag-audit',
    'Audyt WCAG 2.2 AA',
    'audit',
    ['accessibility', 'wcag', 'a11y', 'axe'],
    'Sprawdza zmieniony interfejs pod kątem WCAG 2.2 AA — axe-core przez Playwright, a bez niego ręczna lista kontrolna — i zwraca konkretne poprawki w kodzie (element, kryterium sukcesu, poprawka).'
  ],
  [
    'seo-audit',
    'Techniczny audyt SEO',
    'audit',
    ['seo', 'meta', 'sitemap', 'structured-data'],
    'Sprawdza tytuł i meta description, nagłówki, canonical, robots, sitemap.xml, hreflang, Open Graph, dane strukturalne JSON-LD, alt obrazów, linki i podstawy wydajności. Zwraca poprawki uszeregowane według wagi.'
  ],
  [
    'browser-check',
    'Sprawdzenie w przeglądarce',
    'quality',
    ['playwright', 'screenshots', 'ui', 'mobile'],
    'Weryfikuje zmianę interfejsu w przeglądarce bez okna (Playwright Chromium): zrzuty tylko zmienionego elementu na desktopie i telefonie, błędy konsoli i nieudane żądania. Uruchamia się po zgodzie, bo obrazy kosztują tokeny.'
  ],
  [
    'token-saver',
    'Oszczędzanie tokenów',
    'meta',
    ['tokens', 'context', 'cost', 'sessions'],
    'Zasady pracy, które trzymają kontekst i zużycie nisko: najpierw szukaj, potem czytaj fragmenty zamiast całych plików, skracaj logi, mechaniczną pracę oddawaj skryptom i wiedz, kiedy zrobić /clear i wrócić ze STATE.md.'
  ]
]

const SKILL_STEPS: Record<string, string[]> = {
  task: [
    'Pobierz zadanie (`tasks fetch <id>`) i przeczytaj TASK.md — przy wznowieniu tylko zmiany.',
    'Oceń rozmiar: małe — krótki plan w czacie, duże — SPEC.md do akceptacji.',
    'Po „ok”: gałąź według wzoru z `.tasks/workflow.md`.',
    'Wdrażaj etapami; po każdym zaktualizuj STATE.md.',
    'Uruchom sprawdzenia projektu, pokaż wynik i propozycję commita.'
  ],
  commit: [
    'Przeczytaj konwencję z `.tasks/workflow.md` albo z `git log --oneline -30`.',
    'Pokaż dokładną listę plików (`git status --short`).',
    'Zaproponuj wiadomość i poczekaj na zgodę.',
    'Commit bez stopek; bez push, merge i amend.'
  ],
  review: [
    '`git diff` (albo różnica gałęzi względem bazowej).',
    'Szukaj: błędów logiki, pominiętych przypadków, sekretów, kodu debugowego.',
    'Wypisz znaleziska od najpoważniejszych: plik:linia, problem, poprawka.',
    'Nie zmieniaj kodu, chyba że użytkownik poprosi.'
  ]
}

function skillBody(name: string, title: string, description: string): string {
  const steps = SKILL_STEPS[name] || [
    'Przeczytaj tylko pliki potrzebne do zadania.',
    'Pokaż plan i poczekaj na zgodę, zanim cokolwiek zmienisz.',
    'Raportuj zwięźle: co zrobione, co dalej, otwarte pytania.'
  ]
  return [
    `# ${title}`,
    '',
    description,
    '',
    '## Wywołanie',
    '',
    `- Claude Code: \`/${name}\``,
    `- Codex: \`$${name}\``,
    `- Cursor: reguła \`.cursor/rules/${name}.mdc\``,
    `- Gemini CLI: \`/${name}\``,
    '',
    '## Kroki',
    '',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    '## Zasady',
    '',
    '- Odpowiadaj w języku użytkownika, krótko.',
    '- Notatki użytkownika w STATE.md mają pierwszeństwo przed tym skillem.'
  ].join('\n')
}

const SKILLS: SkillInfo[] = SKILL_SOURCE.map(([name, title, category, tags, description]) => ({
  name,
  title,
  category,
  tags,
  description,
  targets: ALL_TARGETS,
  path: `skills/${name}`,
  body: skillBody(name, title, description),
  installed: {}
}))

const installedSkills = new Map<string, Map<string, Set<SkillTarget>>>([
  [
    'demo-web',
    new Map<string, Set<SkillTarget>>([
      ['task', new Set<SkillTarget>(['claude', 'codex'])],
      ['commit', new Set<SkillTarget>(['claude', 'codex'])],
      ['review', new Set<SkillTarget>(['claude', 'codex'])],
      ['handoff', new Set<SkillTarget>(['claude', 'codex', 'cursor'])],
      ['test-loop', new Set<SkillTarget>(['claude'])],
      ['wcag-audit', new Set<SkillTarget>(['claude'])],
      ['browser-check', new Set<SkillTarget>(['claude'])]
    ])
  ],
  [
    'demo-api',
    new Map<string, Set<SkillTarget>>([
      ['task', new Set<SkillTarget>(['codex'])],
      ['commit', new Set<SkillTarget>(['codex'])],
      ['review', new Set<SkillTarget>(['claude', 'codex'])]
    ])
  ]
])

let skillsSynced = iso(2 * DAY + 4 * HOUR)

function skillsState(): SkillsRepoState {
  return {
    path: SKILLS_REPO,
    url: settings.skillsRepoUrl,
    present: true,
    commit: 'a3f9c21',
    updated: skillsSynced,
    skills: clone(SKILLS)
  }
}

function demoLocalSkills(cwd: string): LocalSkill[] {
  const project = projects.find((p) => cwd === p.path || cwd.startsWith(`${p.path}/`))
  const own = installedSkills.get(project?.id ?? '')
  return SKILLS.map((s) => ({
    name: s.name,
    description: s.description,
    source: own?.has(s.name) ? ('project' as const) : ('user' as const)
  })).toSorted((a, b) => a.source.localeCompare(b.source))
}

const SKILL_PATHS: Record<SkillTarget, (name: string) => string> = {
  claude: (n) => `.claude/skills/${n}/SKILL.md`,
  codex: (n) => `.agents/skills/${n}/SKILL.md`,
  cursor: (n) => `.cursor/rules/${n}.mdc`,
  gemini: (n) => `.gemini/commands/${n}.toml`,
  opencode: (n) => `.opencode/command/${n}.md`,
  windsurf: (n) => `.windsurf/rules/${n}.md`,
  copilot: (n) => `.github/instructions/${n}.instructions.md`
}

const SKILL_STACKS: Record<string, string[]> = {
  'api-tests': ['backend'],
  'backend-tests': ['backend'],
  'browser-check': ['web'],
  'db-migrations': ['database'],
  'design-review': ['web'],
  docker: ['docker'],
  'wcag-audit': ['web'],
  'seo-audit': ['web'],
  pagespeed: ['web'],
  'load-test': ['backend']
}
const disabledSkills = new Map<string, Set<string>>()
const projectTagsOf = (projectId: string): string[] =>
  projectId === 'demo-api' ? ['node', 'backend'] : ['node', 'web']

function projectSkillsMock(projectId: string): ProjectSkillsState {
  const project = getProject(projectId)
  const map = installedSkills.get(project.id)
  const off = disabledSkills.get(project.id) ?? new Set<string>()
  const tags = projectTagsOf(project.id)
  return {
    root: project.path,
    tags,
    cli: true,
    issues: map?.size
      ? []
      : [{ problem: 'no skill is installed for this project', fix: 'press Install or update (agent-skills init)' }],
    skills: SKILLS.map((s) => {
      const stacks = SKILL_STACKS[s.name] ?? []
      const fits = !stacks.length || stacks.some((t) => tags.includes(t))
      const installed = Boolean(map?.get(s.name)?.size)
      const state = off.has(s.name) ? 'disabled' : fits ? 'fits' : installed ? 'enabled' : 'left out'
      return {
        name: s.name,
        title: s.title,
        summary: s.description,
        stacks,
        tokens: 400 + ((s.name.length * 97) % 900),
        budget: 1400,
        fits,
        installed,
        state,
        on: installed && state !== 'disabled'
      }
    })
  }
}

const WEIGHT: Record<Severity, number> = { critical: 25, high: 10, medium: 4, low: 1, info: 0 }
const scoreFrom = (findings: AuditFinding[]): number =>
  Math.max(0, 100 - findings.reduce((s, f) => s + WEIGHT[f.severity], 0))

type FindingInput = Omit<AuditFinding, 'kind' | 'id'> & { id?: string }

function sec(f: FindingInput): AuditFinding {
  return { ...f, kind: 'security', id: f.id || `${f.rule}:${f.file || ''}:${f.line || 0}` }
}

const osv = (id: string) => `https://osv.dev/vulnerability/${id}`

const SECURITY_FINDINGS: Record<Stack, AuditFinding[]> = {
  js: [
    sec({
      rule: 'github-token',
      severity: 'critical',
      title: 'Token GitHub',
      detail: 'Znaleziono: ghp_4f…Q9tZ',
      file: 'scripts/release.sh',
      line: 12,
      fix: 'Unieważnij token na github.com/settings/tokens i użyj sekretu CI.'
    }),
    sec({
      id: 'osv:GHSA-8hc4-vh64-cxmj:axios',
      rule: 'dependency',
      severity: 'high',
      title: 'axios@1.6.2: Server-Side Request Forgery in axios',
      detail: 'GHSA-8hc4-vh64-cxmj (CVE-2024-39338) — npm, package-lock.json',
      file: 'package-lock.json',
      help: osv('GHSA-8hc4-vh64-cxmj'),
      fix: 'Zaktualizuj axios do 1.7.4 lub nowszej.'
    }),
    sec({
      id: 'osv:GHSA-9wv6-86v2-598j:path-to-regexp',
      rule: 'dependency',
      severity: 'high',
      title: 'path-to-regexp@0.1.7: path-to-regexp outputs backtracking regular expressions',
      detail: 'GHSA-9wv6-86v2-598j (CVE-2024-45296) — npm, package-lock.json',
      file: 'package-lock.json',
      help: osv('GHSA-9wv6-86v2-598j'),
      fix: 'Zaktualizuj path-to-regexp do 0.1.10 lub nowszej.'
    }),
    sec({
      rule: 'inner-html',
      severity: 'medium',
      title: 'Wstawianie HTML bez oczyszczenia',
      detail: '<div dangerouslySetInnerHTML={{ __html: stop.noticeHtml }} />',
      file: 'src/components/StopNotice.tsx',
      line: 8,
      fix: 'Użyj textContent albo oczyść HTML (DOMPurify) przed wstawieniem.'
    }),
    sec({
      id: 'osv:GHSA-mwcw-c2x4-8c55:nanoid',
      rule: 'dependency',
      severity: 'medium',
      title: 'nanoid@3.3.7: Predictable results in nanoid generation when given non-integer values',
      detail: 'GHSA-mwcw-c2x4-8c55 (CVE-2024-55565) — npm, package-lock.json',
      file: 'package-lock.json',
      help: osv('GHSA-mwcw-c2x4-8c55'),
      fix: 'Zaktualizuj nanoid do 3.3.8 lub nowszej.'
    }),
    sec({
      rule: 'weak-hash',
      severity: 'medium',
      title: 'Słaby skrót do haseł',
      detail: "const etag = createHash('md5').update(xml).digest('hex')",
      file: 'scripts/build-sitemap.mjs',
      line: 22,
      fix: 'Do haseł używaj bcrypt/argon2, do integralności SHA-256.'
    }),
    sec({
      rule: 'http-url',
      severity: 'low',
      title: 'Adres bez HTTPS w konfiguracji',
      detail: "weatherUrl: 'http://weather.example.org/v1/forecast',",
      file: 'src/config/env.ts',
      line: 7,
      fix: 'Używaj https:// dla usług zewnętrznych.'
    }),
    sec({
      id: 'osv:GHSA-pxg6-pf52-xh8x:cookie',
      rule: 'dependency',
      severity: 'low',
      title: 'cookie@0.6.0: cookie accepts cookie name, path, and domain with out of bounds characters',
      detail: 'GHSA-pxg6-pf52-xh8x (CVE-2024-47764) — npm, package-lock.json',
      file: 'package-lock.json',
      help: osv('GHSA-pxg6-pf52-xh8x'),
      fix: 'Zaktualizuj cookie do 0.7.0 lub nowszej.'
    }),
    sec({
      rule: 'csp-missing',
      severity: 'low',
      title: 'Brak Content-Security-Policy',
      detail: 'index.html nie ustawia CSP, a serwer statyczny nie wysyła nagłówka.',
      file: 'index.html',
      line: 4,
      fix: "Dodaj nagłówek Content-Security-Policy (co najmniej default-src 'self') w konfiguracji serwera."
    }),
    sec({
      rule: 'deps-range',
      severity: 'info',
      title: 'Zakresy wersji „^” w zależnościach produkcyjnych',
      detail: '6 zależności bez przypiętej wersji; lockfile jest w repozytorium.',
      file: 'package.json',
      fix: 'W porządku przy lockfile; przy bibliotece rozważ węższe zakresy.'
    }),
    sec({
      rule: 'osv-summary',
      severity: 'info',
      title: 'Sprawdzono zależności w bazie OSV',
      detail: '1 184 pakiety npm, 4 z podatnościami.',
      file: 'package-lock.json'
    })
  ],
  py: [
    sec({
      rule: 'private-key',
      severity: 'critical',
      title: 'Klucz prywatny w repozytorium',
      detail: 'Znaleziono: nagłówek klucza prywatnego RSA (BEGIN RSA PRIVATE KEY)',
      file: 'deploy/keys/staging_rsa',
      line: 1,
      fix: 'Usuń klucz z repozytorium i historii, wygeneruj nowy.'
    }),
    sec({
      rule: 'sql-concat',
      severity: 'high',
      title: 'Zapytanie SQL sklejane z tekstu',
      detail: `cursor.execute(f"SELECT * FROM departures_departure WHERE status = '{status}'")`,
      file: 'departures/reports.py',
      line: 41,
      fix: 'Użyj zapytań parametryzowanych albo ORM.'
    }),
    sec({
      id: 'osv:GHSA-m9g8-fxxm-xg86:django',
      rule: 'dependency',
      severity: 'high',
      title: 'Django@5.1.3: Django SQL injection in HasKey(lhs, rhs) on Oracle',
      detail: 'GHSA-m9g8-fxxm-xg86 (CVE-2024-53908) — PyPI, requirements.txt',
      file: 'requirements.txt',
      help: osv('GHSA-m9g8-fxxm-xg86'),
      fix: 'Zaktualizuj Django do 5.1.4 lub nowszej.'
    }),
    sec({
      rule: 'unsafe-deserialize',
      severity: 'high',
      title: 'Niebezpieczna deserializacja',
      detail: 'return pickle.loads(raw)',
      file: 'notifications/cache.py',
      line: 17,
      fix: 'Użyj formatu danych (JSON) albo bezpiecznego loadera (yaml.safe_load).'
    }),
    sec({
      rule: 'debug-on',
      severity: 'medium',
      title: 'Tryb debug włączony w konfiguracji',
      detail: 'DEBUG = True',
      file: 'config/settings.py',
      line: 12,
      fix: 'Włączaj debug tylko lokalnie, przez zmienną środowiskową.'
    }),
    sec({
      rule: 'cors-any',
      severity: 'medium',
      title: 'CORS dla każdej domeny',
      detail: 'CORS_ALLOW_ALL_ORIGINS = True',
      file: 'config/settings.py',
      line: 36,
      fix: 'Ogranicz CORS do znanych domen.'
    }),
    sec({
      id: 'osv:GHSA-9wx4-h78v-vm56:requests',
      rule: 'dependency',
      severity: 'medium',
      title:
        'requests@2.31.0: Requests Session object does not verify requests after making first request with verify=False',
      detail: 'GHSA-9wx4-h78v-vm56 (CVE-2024-35195) — PyPI, requirements-dev.txt',
      file: 'requirements-dev.txt',
      help: osv('GHSA-9wx4-h78v-vm56'),
      fix: 'Zaktualizuj requests do 2.32.0 lub nowszej.'
    }),
    sec({
      rule: 'http-url',
      severity: 'low',
      title: 'Adres bez HTTPS w konfiguracji',
      detail: 'GTFS_URL = "http://gtfs.example.org/feed/v2"',
      file: 'departures/integrations/gtfs.py',
      line: 8,
      fix: 'Używaj https:// dla usług zewnętrznych.'
    }),
    sec({
      rule: 'env-example',
      severity: 'low',
      title: '.env.example zawiera adres bazy z hasłem',
      detail: 'DATABASE_URL=postgres://transit:transit123@db/transit',
      file: '.env.example',
      line: 3,
      fix: 'Zostaw w przykładzie tylko nazwy zmiennych albo wartości-wypełniacze.'
    }),
    sec({
      rule: 'osv-summary',
      severity: 'info',
      title: 'Sprawdzono zależności w bazie OSV',
      detail: '86 pakietów PyPI, 2 z podatnościami.',
      file: 'requirements.txt'
    })
  ],
  php: [
    sec({
      rule: 'env-tracked',
      severity: 'high',
      title: 'Plik .env jest w repozytorium',
      detail: 'Plik z sekretami środowiska jest śledzony przez git.',
      file: '.env',
      fix: 'git rm --cached .env, dodaj .env do .gitignore, a do repo dodaj .env.example bez wartości.'
    }),
    sec({
      rule: 'unsafe-deserialize',
      severity: 'high',
      title: 'Niebezpieczna deserializacja',
      detail: '$data = unserialize($payload);',
      file: 'app/Support/LegacyImport.php',
      line: 33,
      fix: 'Użyj formatu danych (JSON) albo bezpiecznego loadera.'
    }),
    sec({
      id: 'osv:GHSA-gv7v-rgg6-548h:laravel/framework',
      rule: 'dependency',
      severity: 'high',
      title: 'laravel/framework@11.30.0: Laravel environment manipulation via query string',
      detail: 'GHSA-gv7v-rgg6-548h (CVE-2024-52301) — Packagist, composer.lock',
      file: 'composer.lock',
      help: osv('GHSA-gv7v-rgg6-548h'),
      fix: 'Zaktualizuj laravel/framework do 11.31.0 lub nowszej.'
    }),
    sec({
      rule: 'debug-on',
      severity: 'medium',
      title: 'Tryb debug włączony w konfiguracji',
      detail: 'APP_DEBUG=true',
      file: '.env',
      line: 4,
      fix: 'Włączaj debug tylko lokalnie, przez zmienną środowiskową.'
    }),
    sec({
      rule: 'inner-html',
      severity: 'medium',
      title: 'Wstawianie HTML bez oczyszczenia',
      detail: 'preview.innerHTML = marked(content)',
      file: 'resources/js/editor.js',
      line: 53,
      fix: 'Użyj textContent albo oczyść HTML (DOMPurify) przed wstawieniem.'
    }),
    sec({
      rule: 'weak-hash',
      severity: 'medium',
      title: 'Słaby skrót do haseł',
      detail: '$name = md5($file->getClientOriginalName());',
      file: 'app/Services/MediaService.php',
      line: 27,
      fix: 'Do nazw plików użyj Str::uuid(), do integralności SHA-256.'
    }),
    sec({
      rule: 'http-url',
      severity: 'low',
      title: 'Adres bez HTTPS w konfiguracji',
      detail: "'newsletter' => 'http://api.newsletter-partner.pl/v1',",
      file: 'config/services.php',
      line: 18,
      fix: 'Używaj https:// dla usług zewnętrznych.'
    }),
    sec({
      rule: 'osv-summary',
      severity: 'info',
      title: 'Sprawdzono zależności w bazie OSV',
      detail: '112 pakietów Packagist i 640 npm, 1 z podatnością.',
      file: 'composer.lock'
    })
  ]
}

function wcag(
  rule: string,
  i: number,
  severity: Severity,
  title: string,
  detail: string,
  target: string,
  fix: string
): AuditFinding {
  return {
    id: `wcag:${rule}:${i}`,
    kind: 'wcag',
    rule,
    severity,
    title,
    detail,
    target,
    help: `https://dequeuniversity.com/rules/axe/4.10/${rule}`,
    fix
  }
}

const WCAG_FINDINGS: AuditFinding[] = [
  wcag(
    'color-contrast',
    0,
    'high',
    'Elementy muszą spełniać minimalne progi kontrastu kolorów',
    'Popraw jedno z poniższych: · Element ma niewystarczający kontrast 2.9:1 (kolor tekstu: #8a94a6, tło: #ffffff, rozmiar: 14px). Oczekiwany kontrast 4.5:1',
    '.btn-secondary',
    'Zwiększ kontrast tekstu do co najmniej 4.5:1 (3:1 dla dużego tekstu).'
  ),
  wcag(
    'color-contrast',
    1,
    'high',
    'Elementy muszą spełniać minimalne progi kontrastu kolorów',
    'Popraw jedno z poniższych: · Element ma niewystarczający kontrast 3.1:1 (kolor tekstu: #9ca3af, tło: #f9fafb, rozmiar: 13px)',
    '.departure-row .time-planned',
    'Zwiększ kontrast tekstu do co najmniej 4.5:1 (3:1 dla dużego tekstu).'
  ),
  wcag(
    'label',
    0,
    'high',
    'Elementy formularza muszą mieć etykiety',
    'Popraw jedno z poniższych: · Element nie ma powiązanej etykiety · Atrybut aria-label nie istnieje · Element nie ma atrybutu title',
    '#settings-form input[name="stopCode"]',
    'Powiąż pole z etykietą <label for> albo dodaj aria-label.'
  ),
  wcag(
    'label',
    1,
    'high',
    'Elementy formularza muszą mieć etykiety',
    'Popraw jedno z poniższych: · Element nie ma powiązanej etykiety · Placeholder nie zastępuje etykiety',
    '#settings-form input[name="radius"]',
    'Powiąż pole z etykietą <label for> albo dodaj aria-label.'
  ),
  wcag(
    'button-name',
    0,
    'high',
    'Przyciski muszą mieć rozpoznawalny tekst',
    'Popraw jedno z poniższych: · Element nie ma tekstu widocznego dla czytników ekranu · Atrybut aria-label nie istnieje',
    'header .favorites-toggle',
    'Dodaj tekst przycisku albo aria-label.'
  ),
  wcag(
    'target-size',
    0,
    'medium',
    'Cele dotyku muszą mieć wystarczający rozmiar i odstęp',
    'Cel dotyku ma 18×18 px i nachodzi na sąsiedni (WCAG 2.2, 2.5.8)',
    '.gallery-thumbs button:nth-child(2)',
    'Powiększ cel dotyku do co najmniej 24×24 px (WCAG 2.2, 2.5.8).'
  ),
  wcag(
    'target-size',
    1,
    'medium',
    'Cele dotyku muszą mieć wystarczający rozmiar i odstęp',
    'Cel dotyku ma 20×16 px',
    '.pagination a[rel="next"]',
    'Powiększ cel dotyku do co najmniej 24×24 px (WCAG 2.2, 2.5.8).'
  ),
  wcag(
    'heading-order',
    0,
    'medium',
    'Poziomy nagłówków powinny rosnąć tylko o jeden',
    'Nagłówek H4 występuje bezpośrednio po H2',
    '.stop-card h4',
    'Nie pomijaj poziomów nagłówków.'
  ),
  wcag(
    'region',
    0,
    'medium',
    'Cała treść strony powinna znajdować się w punktach orientacyjnych',
    'Pasek komunikatów jest poza <header>, <main> i <footer>',
    '.notice-bar',
    'Umieść treść w punktach orientacyjnych (header, nav, main, footer).'
  ),
  wcag(
    'image-redundant-alt',
    0,
    'low',
    'Tekst alternatywny obrazu nie powinien powtarzać tekstu obok',
    'Alt „Rynek” powtarza podpis przystanku',
    '.stop-card:nth-child(3) img',
    'Ustaw alt="" dla obrazu, którego treść jest już w podpisie.'
  ),
  wcag(
    'empty-table-header',
    0,
    'low',
    'Nagłówki tabeli powinny mieć widoczny tekst',
    'Pusty <th> w tabeli porównania wariantów',
    '.variants-table th:first-child',
    'Dodaj tekst nagłówka albo zamień komórkę na <td>.'
  )
]

function seo(rule: string, severity: Severity, title: string, detail: string, fix: string, url: string): AuditFinding {
  return { id: `seo:${rule}`, kind: 'seo', rule, severity, title, detail, fix, target: url }
}

function seoFindings(url: string): AuditFinding[] {
  const origin = url.replace(/\/+$/, '')
  return [
    seo(
      'description',
      'medium',
      'Brak meta description',
      'Wyszukiwarka sama wybierze fragment strony do wyniku.',
      'Dodaj <meta name="description"> (70–160 znaków).',
      url
    ),
    seo(
      'img-alt',
      'medium',
      'Obrazy bez alt (3 z 24)',
      '/img/mapy/centrum.webp\n/img/przystanki/s-207.webp\n/img/ikony/tramwaj.svg',
      'Dodaj alt opisujący obraz albo alt="" dla dekoracji.',
      url
    ),
    seo(
      'page-weight',
      'medium',
      'Ciężka strona (3840 KB)',
      'Największe: hero.jpg (1,6 MB), vendor.js (812 KB).',
      'Kompresuj obrazy (WebP/AVIF), dziel JS, włącz cache.',
      url
    ),
    seo(
      'load-time',
      'medium',
      'Długie ładowanie (4.6 s)',
      'Zdarzenie load w badanej przeglądarce.',
      'Sprawdź blokujące skrypty, rozmiar obrazów i czas odpowiedzi serwera.',
      url
    ),
    seo(
      `broken:${origin}/linie/nocne-2025`,
      'medium',
      'Niedziałający link wewnętrzny',
      `${origin}/linie/nocne-2025 → HTTP 404`,
      'Popraw adres albo dodaj przekierowanie.',
      url
    ),
    seo(
      'title-length',
      'low',
      'Tytuł o nietypowej długości',
      '7 znaków: „Tablica”',
      'Celuj w 30–60 znaków, żeby wyszukiwarka nie ucinała tytułu.',
      url
    ),
    seo(
      'h1-many',
      'low',
      'Kilka nagłówków H1 (2)',
      'Jesienna wyprzedaż · Nowości',
      'Zostaw jeden H1, pozostałe zamień na H2.',
      url
    ),
    seo(
      'canonical',
      'low',
      'Brak adresu kanonicznego',
      'Brak <link rel="canonical">.',
      'Dodaj adres kanoniczny, żeby uniknąć duplikatów (parametry, wersje z / i bez).',
      url
    ),
    seo(
      'og',
      'low',
      'Niepełne Open Graph',
      'Brakuje: og:description, og:image',
      'Uzupełnij og:title, og:description i og:image dla podglądów w mediach społecznościowych.',
      url
    ),
    seo('sitemap', 'low', 'Brak mapy strony', 'HTTP 404', 'Wygeneruj /sitemap.xml i wskaż ją w robots.txt.', url),
    seo(
      'structured-data',
      'info',
      'Brak danych strukturalnych',
      'Brak JSON-LD (schema.org).',
      'Dodaj JSON-LD odpowiedni dla treści (Organization, WebSite, BreadcrumbList).',
      url
    ),
    seo(
      'favicon',
      'info',
      'Favicona tylko w SVG',
      'Starsze przeglądarki i część czytników kanałów nie pokażą ikony.',
      'Dodaj też <link rel="icon" href="/favicon.ico" sizes="32x32">.',
      url
    )
  ]
}

function auditToPrompt(report: AuditReport, ids: string[]): string {
  const chosen = report.findings.filter((f) => !ids.length || ids.includes(f.id))
  const label = { security: 'bezpieczeństwa', wcag: 'dostępności (WCAG 2.2 AA)', seo: 'SEO' }[report.kind]
  const lines = chosen.slice(0, 40).map((f, i) => {
    const where = f.file ? ` [${f.file}${f.line ? `:${f.line}` : ''}]` : f.target ? ` [${f.target}]` : ''
    return `${i + 1}. (${f.severity}) ${f.title}${where} — ${f.detail.split('\n')[0]}${f.fix ? ` Propozycja: ${f.fix}` : ''}`
  })
  return [
    `Audyt ${label} dla ${report.target} znalazł ${chosen.length} problemów. Popraw je w kodzie, zaczynając od najpoważniejszych:`,
    ...lines,
    'Przy każdej poprawce sprawdź, czy nie psujesz zachowania. Na końcu wypisz, co poprawiłeś, a czego nie (i dlaczego). Bez commita.'
  ].join('\n')
}

interface Palette {
  bg: string
  fg: string
  side: string
  accent: string
  comment: string
  keyword: string
  string: string
  number: string
  func: string
  type: string
  ansi: [string, string, string, string, string, string]
}

function themeFrom(id: string, label: string, type: ThemeData['type'], p: Palette): ThemeData {
  const [r, g, y, b, m, c] = p.ansi
  return {
    id,
    label,
    type,
    colors: {
      'editor.background': p.bg,
      'editor.foreground': p.fg,
      'sideBar.background': p.side,
      'activityBar.background': p.side,
      focusBorder: p.accent,
      'button.background': p.accent,
      'textLink.foreground': p.accent,
      'terminal.background': p.bg,
      'terminal.foreground': p.fg,
      'terminal.ansiRed': r,
      'terminal.ansiGreen': g,
      'terminal.ansiYellow': y,
      'terminal.ansiBlue': b,
      'terminal.ansiMagenta': m,
      'terminal.ansiCyan': c,
      'terminal.ansiBrightBlack': p.comment
    },
    tokenColors: [
      { scope: ['comment'], settings: { foreground: p.comment, fontStyle: 'italic' } },
      { scope: ['keyword', 'storage'], settings: { foreground: p.keyword } },
      { scope: ['string'], settings: { foreground: p.string } },
      { scope: ['constant.numeric', 'constant.language'], settings: { foreground: p.number } },
      { scope: ['entity.name.function', 'support.function'], settings: { foreground: p.func } },
      { scope: ['entity.name.type', 'support.type', 'entity.name.class'], settings: { foreground: p.type } }
    ]
  }
}

interface FakeTheme {
  id: string
  label: string
  source: ThemeInfo['source']
  type: ThemeData['type']
  extension: string
  palette: Palette
}

const PALETTES: Record<string, Palette> = {
  oneDark: {
    bg: '#282C34',
    fg: '#ABB2BF',
    side: '#21252B',
    accent: '#61AFEF',
    comment: '#5C6370',
    keyword: '#C678DD',
    string: '#98C379',
    number: '#D19A66',
    func: '#61AFEF',
    type: '#E5C07B',
    ansi: ['#E06C75', '#98C379', '#E5C07B', '#61AFEF', '#C678DD', '#56B6C2']
  },
  tokyoNight: {
    bg: '#1A1B26',
    fg: '#A9B1D6',
    side: '#16161E',
    accent: '#7AA2F7',
    comment: '#565F89',
    keyword: '#BB9AF7',
    string: '#9ECE6A',
    number: '#FF9E64',
    func: '#7AA2F7',
    type: '#2AC3DE',
    ansi: ['#F7768E', '#9ECE6A', '#E0AF68', '#7AA2F7', '#BB9AF7', '#7DCFFF']
  },
  githubLight: {
    bg: '#FFFFFF',
    fg: '#1F2328',
    side: '#F6F8FA',
    accent: '#0969DA',
    comment: '#6E7781',
    keyword: '#CF222E',
    string: '#0A3069',
    number: '#0550AE',
    func: '#8250DF',
    type: '#953800',
    ansi: ['#CF222E', '#116329', '#4D2D00', '#0969DA', '#8250DF', '#1B7C83']
  },
  catppuccin: {
    bg: '#1E1E2E',
    fg: '#CDD6F4',
    side: '#181825',
    accent: '#CBA6F7',
    comment: '#9399B2',
    keyword: '#CBA6F7',
    string: '#A6E3A1',
    number: '#FAB387',
    func: '#89B4FA',
    type: '#F9E2AF',
    ansi: ['#F38BA8', '#A6E3A1', '#F9E2AF', '#89B4FA', '#F5C2E7', '#94E2D5']
  },
  dracula: {
    bg: '#282A36',
    fg: '#F8F8F2',
    side: '#21222C',
    accent: '#BD93F9',
    comment: '#6272A4',
    keyword: '#FF79C6',
    string: '#F1FA8C',
    number: '#BD93F9',
    func: '#50FA7B',
    type: '#8BE9FD',
    ansi: ['#FF5555', '#50FA7B', '#F1FA8C', '#BD93F9', '#FF79C6', '#8BE9FD']
  },
  darkModern: {
    bg: '#1F1F1F',
    fg: '#CCCCCC',
    side: '#181818',
    accent: '#0078D4',
    comment: '#6A9955',
    keyword: '#569CD6',
    string: '#CE9178',
    number: '#B5CEA8',
    func: '#DCDCAA',
    type: '#4EC9B0',
    ansi: ['#F14C4C', '#23D18B', '#F5F543', '#3B8EEA', '#D670D6', '#29B8DB']
  },
  lightModern: {
    bg: '#FFFFFF',
    fg: '#3B3B3B',
    side: '#F8F8F8',
    accent: '#005FB8',
    comment: '#008000',
    keyword: '#0000FF',
    string: '#A31515',
    number: '#098658',
    func: '#795E26',
    type: '#267F99',
    ansi: ['#CD3131', '#107C10', '#949800', '#0451A5', '#BC05BC', '#0598BC']
  },
  solarizedLight: {
    bg: '#FDF6E3',
    fg: '#657B83',
    side: '#EEE8D5',
    accent: '#268BD2',
    comment: '#93A1A1',
    keyword: '#859900',
    string: '#2AA198',
    number: '#D33682',
    func: '#268BD2',
    type: '#B58900',
    ansi: ['#DC322F', '#859900', '#B58900', '#268BD2', '#D33682', '#2AA198']
  },
  nord: {
    bg: '#2E3440',
    fg: '#D8DEE9',
    side: '#2E3440',
    accent: '#88C0D0',
    comment: '#616E88',
    keyword: '#81A1C1',
    string: '#A3BE8C',
    number: '#B48EAD',
    func: '#88C0D0',
    type: '#8FBCBB',
    ansi: ['#BF616A', '#A3BE8C', '#EBCB8B', '#81A1C1', '#B48EAD', '#88C0D0']
  },
  rosePine: {
    bg: '#191724',
    fg: '#E0DEF4',
    side: '#1F1D2E',
    accent: '#C4A7E7',
    comment: '#6E6A86',
    keyword: '#31748F',
    string: '#F6C177',
    number: '#EBBCBA',
    func: '#EBBCBA',
    type: '#9CCFD8',
    ansi: ['#EB6F92', '#31748F', '#F6C177', '#9CCFD8', '#C4A7E7', '#EBBCBA']
  },
  gruvbox: {
    bg: '#282828',
    fg: '#D4BE98',
    side: '#1D2021',
    accent: '#D8A657',
    comment: '#928374',
    keyword: '#EA6962',
    string: '#A9B665',
    number: '#D3869B',
    func: '#A9B665',
    type: '#D8A657',
    ansi: ['#EA6962', '#A9B665', '#D8A657', '#7DAEA3', '#D3869B', '#89B482']
  }
}

const FAKE_THEMES: FakeTheme[] = [
  {
    id: 'vscode:zhuangtongfa.material-theme:One Dark Pro',
    label: 'One Dark Pro',
    source: 'vscode',
    type: 'dark',
    extension: 'zhuangtongfa.material-theme',
    palette: PALETTES.oneDark
  },
  {
    id: 'vscode:enkia.tokyo-night:Tokyo Night',
    label: 'Tokyo Night',
    source: 'vscode',
    type: 'dark',
    extension: 'enkia.tokyo-night',
    palette: PALETTES.tokyoNight
  },
  {
    id: 'vscode:github.github-vscode-theme:GitHub Light Default',
    label: 'GitHub Light Default',
    source: 'vscode',
    type: 'light',
    extension: 'github.github-vscode-theme',
    palette: PALETTES.githubLight
  },
  {
    id: 'vscode:vscode.theme-defaults:Dark Modern',
    label: 'Dark Modern',
    source: 'vscode',
    type: 'dark',
    extension: 'vscode.theme-defaults',
    palette: PALETTES.darkModern
  },
  {
    id: 'vscode:vscode.theme-defaults:Light Modern',
    label: 'Light Modern',
    source: 'vscode',
    type: 'light',
    extension: 'vscode.theme-defaults',
    palette: PALETTES.lightModern
  },
  {
    id: 'cursor:catppuccin.catppuccin-vsc:Catppuccin Mocha',
    label: 'Catppuccin Mocha',
    source: 'cursor',
    type: 'dark',
    extension: 'catppuccin.catppuccin-vsc',
    palette: PALETTES.catppuccin
  },
  {
    id: 'cursor:vscode.theme-solarized-light:Solarized Light',
    label: 'Solarized Light',
    source: 'cursor',
    type: 'light',
    extension: 'vscode.theme-solarized-light',
    palette: PALETTES.solarizedLight
  },
  {
    id: 'windsurf:arcticicestudio.nord-visual-studio-code:Nord',
    label: 'Nord',
    source: 'windsurf',
    type: 'dark',
    extension: 'arcticicestudio.nord-visual-studio-code',
    palette: PALETTES.nord
  }
]

const downloadedThemes: FakeTheme[] = []

function previewOf(theme: ThemeData): ThemeInfo['preview'] {
  const v = themeToVars(theme)
  return { bg: v['--bg'], fg: v['--fg'], accent: v['--accent'], side: v['--side'] }
}

function themeInfo(t: FakeTheme): ThemeInfo {
  return {
    id: t.id,
    label: t.label,
    source: t.source,
    type: t.type,
    extension: t.extension,
    preview: previewOf(themeFrom(t.id, t.label, t.type, t.palette))
  }
}

function demoWindow(title: string, color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="${color}"/><rect x="0" y="0" width="320" height="24" fill="#00000033"/><text x="12" y="17" font-family="Inter,Arial,sans-serif" font-size="12" fill="#fff">${title}</text></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

function svgIcon(letter: string, bg: string, fg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${bg}"/><text x="32" y="43" font-family="Inter,Arial,sans-serif" font-size="30" font-weight="700" text-anchor="middle" fill="${fg}">${letter}</text></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

interface MarketEntry {
  ext: MarketExtension
  themes: Array<{ label: string; type: ThemeData['type']; palette: Palette }>
}

function market(
  namespace: string,
  name: string,
  displayName: string,
  description: string,
  version: string,
  downloads: number,
  icon: [string, string, string],
  themes: MarketEntry['themes']
): MarketEntry {
  return {
    ext: {
      id: `${namespace}.${name}`,
      namespace,
      name,
      displayName,
      description,
      version,
      downloads,
      icon: svgIcon(...icon),
      categories: ['Themes'],
      download: `https://open-vsx.org/api/${namespace}/${name}/${version}/file/${namespace}.${name}-${version}.vsix`
    },
    themes
  }
}

const MARKET: MarketEntry[] = [
  market(
    'zhuangtongfa',
    'material-theme',
    'One Dark Pro',
    'Atom‘s iconic One Dark theme for Visual Studio Code',
    '3.19.0',
    9_412_380,
    ['1', '#282C34', '#61AFEF'],
    [{ label: 'One Dark Pro', type: 'dark', palette: PALETTES.oneDark }]
  ),
  market(
    'dracula-theme',
    'theme-dracula',
    'Dracula Theme Official',
    'Official Dracula Theme. A dark theme for many editors, shells, and more.',
    '2.25.1',
    7_806_114,
    ['D', '#282A36', '#BD93F9'],
    [{ label: 'Dracula Theme', type: 'dark', palette: PALETTES.dracula }]
  ),
  market(
    'github',
    'github-vscode-theme',
    'GitHub Theme',
    'GitHub theme for VS Code',
    '6.3.5',
    4_602_957,
    ['G', '#24292F', '#FFFFFF'],
    [{ label: 'GitHub Light Default', type: 'light', palette: PALETTES.githubLight }]
  ),
  market(
    'catppuccin',
    'catppuccin-vsc',
    'Catppuccin for VSCode',
    'Soothing pastel theme for VSCode',
    '3.17.0',
    3_318_402,
    ['C', '#1E1E2E', '#CBA6F7'],
    [{ label: 'Catppuccin Mocha', type: 'dark', palette: PALETTES.catppuccin }]
  ),
  market(
    'enkia',
    'tokyo-night',
    'Tokyo Night',
    'A clean Visual Studio Code theme that celebrates the lights of Downtown Tokyo at night.',
    '1.1.2',
    2_104_771,
    ['T', '#1A1B26', '#7AA2F7'],
    [{ label: 'Tokyo Night', type: 'dark', palette: PALETTES.tokyoNight }]
  ),
  market(
    'arcticicestudio',
    'nord-visual-studio-code',
    'Nord',
    'An arctic, north-bluish clean and elegant Visual Studio Code theme.',
    '0.19.0',
    1_905_233,
    ['N', '#2E3440', '#88C0D0'],
    [{ label: 'Nord', type: 'dark', palette: PALETTES.nord }]
  ),
  market(
    'sainnhe',
    'gruvbox-material',
    'Gruvbox Material',
    'Gruvbox with Material Palette',
    '6.5.2',
    1_203_668,
    ['G', '#282828', '#D8A657'],
    [{ label: 'Gruvbox Material Dark', type: 'dark', palette: PALETTES.gruvbox }]
  ),
  market(
    'mvllow',
    'rose-pine',
    'Rosé Pine',
    'All natural pine, faux fur and a bit of soho vibes for the classy minimalist',
    '2.14.0',
    912_540,
    ['R', '#191724', '#EBBCBA'],
    [{ label: 'Rosé Pine', type: 'dark', palette: PALETTES.rosePine }]
  )
]

const INSTALLED_EXTENSIONS: InstalledExtension[] = [
  { id: 'anthropic.claude-code', name: 'Claude Code for VS Code', version: '2.3.8', editor: 'vscode', themes: 0 },
  { id: 'catppuccin.catppuccin-vsc', name: 'Catppuccin for VSCode', version: '3.17.0', editor: 'cursor', themes: 4 },
  { id: 'dbaeumer.vscode-eslint', name: 'ESLint', version: '3.0.16', editor: 'cursor', themes: 0 },
  { id: 'github.github-vscode-theme', name: 'GitHub Theme', version: '6.3.5', editor: 'vscode', themes: 9 },
  { id: 'arcticicestudio.nord-visual-studio-code', name: 'Nord', version: '0.19.0', editor: 'windsurf', themes: 1 },
  { id: 'zhuangtongfa.material-theme', name: 'One Dark Pro', version: '3.19.0', editor: 'vscode', themes: 4 },
  {
    id: 'bmewburn.vscode-intelephense-client',
    name: 'PHP Intelephense',
    version: '1.14.4',
    editor: 'cursor',
    themes: 0
  },
  { id: 'esbenp.prettier-vscode', name: 'Prettier - Code formatter', version: '11.0.0', editor: 'vscode', themes: 0 },
  { id: 'ms-python.python', name: 'Python', version: '2025.16.0', editor: 'vscode', themes: 0 },
  { id: 'enkia.tokyo-night', name: 'Tokyo Night', version: '1.1.2', editor: 'vscode', themes: 2 }
]

const EDITOR_NAME: Record<'vscode' | 'cursor' | 'windsurf', string> = {
  vscode: 'VS Code',
  cursor: 'Cursor',
  windsurf: 'Windsurf'
}

const DEFAULT_PIPELINES: Pipeline[] = [
  {
    id: 'plan-build-review',
    name: 'Plan → wykonanie → przegląd',
    description: 'Claude planuje, Codex wdraża, Claude sprawdza zmiany przed commitem.',
    steps: [
      {
        id: 'plan',
        agent: 'claude',
        role: 'Planista',
        stage: 1,
        allowEdits: false,
        prompt:
          'Przeanalizuj cel i projekt. Wypisz plan w krokach: pliki do zmiany, ryzyka, sposób weryfikacji. Nie zmieniaj plików.'
      },
      {
        id: 'build',
        agent: 'codex',
        role: 'Wykonawca',
        stage: 2,
        allowEdits: true,
        prompt:
          'Zrealizuj plan z pliku przekazania. Trzymaj się konwencji projektu. Uruchom sprawdzenia projektu i popraw błędy wynikające z Twoich zmian.'
      },
      {
        id: 'review',
        agent: 'claude',
        role: 'Recenzent',
        stage: 3,
        allowEdits: false,
        prompt:
          'Przejrzyj zmiany (git diff) pod kątem błędów, pominiętych przypadków i zgodności z planem. Wypisz problemy od najpoważniejszych i propozycję wiadomości commita w stylu historii repo.'
      }
    ]
  },
  {
    id: 'triple-audit',
    name: 'Trzy audyty równolegle',
    description:
      'Bezpieczeństwo, dostępność i SEO sprawdzane jednocześnie przez różnych agentów, potem jeden plan poprawek.',
    steps: [
      {
        id: 'sec',
        agent: 'claude',
        role: 'Bezpieczeństwo',
        stage: 1,
        allowEdits: false,
        prompt:
          'Przeprowadź przegląd bezpieczeństwa zmian i kluczowych modułów: wstrzyknięcia, autoryzacja, sekrety, zależności. Lista znalezisk z ważnością i plikiem.'
      },
      {
        id: 'a11y',
        agent: 'gemini',
        role: 'Dostępność',
        stage: 1,
        allowEdits: false,
        prompt:
          'Sprawdź komponenty interfejsu pod kątem WCAG 2.2 AA: etykiety, kontrast, obsługa klawiaturą, focus, ARIA. Lista znalezisk z plikiem i poprawką.'
      },
      {
        id: 'seo',
        agent: 'codex',
        role: 'SEO',
        stage: 1,
        allowEdits: false,
        prompt:
          'Sprawdź szablony stron pod kątem SEO: meta, nagłówki, canonical, dane strukturalne, sitemap, wydajność. Lista znalezisk z plikiem.'
      },
      {
        id: 'merge',
        agent: 'claude',
        role: 'Koordynator',
        stage: 2,
        allowEdits: false,
        prompt:
          'Połącz wyniki trzech audytów w jeden plan poprawek, uszereguj według ważności, usuń duplikaty i oszacuj pracochłonność.'
      }
    ]
  },
  {
    id: 'fix-test-docs',
    name: 'Poprawka, testy, dokumentacja',
    description: 'Codex poprawia, Claude dopisuje testy i uruchamia sprawdzenia, Gemini aktualizuje .docs.',
    steps: [
      {
        id: 'fix',
        agent: 'codex',
        role: 'Poprawka',
        stage: 1,
        allowEdits: true,
        prompt: 'Wprowadź poprawkę opisaną w celu. Minimalna zmiana, zgodna z konwencjami projektu.'
      },
      {
        id: 'tests',
        agent: 'claude',
        role: 'Testy',
        stage: 2,
        allowEdits: true,
        prompt:
          'Dopisz lub popraw testy dla tej zmiany i uruchom tylko testy, których zmiana dotyczy. Nie zmieniaj testów tylko po to, żeby przeszły.'
      },
      {
        id: 'docs',
        agent: 'gemini',
        role: 'Dokumentacja',
        stage: 3,
        allowEdits: true,
        prompt:
          'Zaktualizuj dokumentację w .docs/ (i README, jeśli trzeba) zgodnie z wprowadzoną zmianą. Tylko to, czego zmiana dotyczy.'
      }
    ]
  }
]

let pipelines: Pipeline[] = clone(DEFAULT_PIPELINES)

function stepOutput(step: PipelineStep, goal: string, project: Project): string {
  const prof = PROFILES[stackOf(project.id)]
  const checks = (project.config.checks || [prof.testCmd]).map((c) => `\`${c}\``).join(', ')
  switch (step.id) {
    case 'plan':
      return `▸ Read: ${prof.main}\n▸ Grep: ${prof.src}/\n\n## Plan\n\n**Cel:** ${goal}\n\n${prof.plan.map((p, i) => `${i + 1}. ${p}`).join('\n')}\n\n### Ryzyka\n\n- zmiana kształtu zapisanych danych — potrzebna migracja starego klucza\n- równoległe żądania przy szybkim klikaniu (opóźnienie zapisu)\n\n### Weryfikacja\n\n${checks}, potem ręcznie w przeglądarce (desktop i telefon).`
    case 'build':
      return `▸ Edit: ${prof.main}\n▸ Edit: ${prof.second}\n▸ Write: ${prof.testFile}\n▸ Bash: ${prof.testCmd}\n\nWdrożone zgodnie z planem (punkty 1–3, punkt 4 częściowo).\n\n- ${prof.main} — nowa logika i obsługa przypadków brzegowych\n- ${prof.second} — podłączenie w interfejsie, komunikaty błędów\n- ${prof.testFile} — 5 nowych przypadków\n\nSprawdzenia: ${checks} — **wszystko przechodzi**.`
    case 'review':
      return `▸ Bash: git diff --stat\n\n### Wynik przeglądu\n\n1. **Średnie** — \`${prof.main}\`: brak obsługi odpowiedzi 409 z API; użytkownik nie dowie się, że przystanek zlikwidowano.\n2. **Niskie** — \`${prof.second}\`: komunikat błędu bez \`role="alert"\`, czytnik ekranu go nie ogłosi.\n3. **Drobne** — nieużywany import w \`${prof.testFile}\`.\n\nZgodność z planem: tak, poza punktem 4 (scalanie po zalogowaniu — osobny krok).\n\n**Propozycja commita:** \`${proposal(project).message}\``
    case 'sec':
      return `▸ Grep: sekrety, eval, innerHTML\n▸ Bash: npm audit --omit=dev\n\n### Bezpieczeństwo\n\n| Ważność | Plik | Problem |\n|---|---|---|\n| wysoka | \`scripts/release.sh:12\` | token GitHub w skrypcie |\n| średnia | \`src/components/StopNotice.tsx:8\` | HTML z API bez oczyszczenia |\n| niska | \`src/config/env.ts:7\` | adres API pogody bez HTTPS |\n\nZależności: 4 podatne pakiety (axios, path-to-regexp, nanoid, cookie) — wszystkie z gotową poprawką.`
    case 'a11y':
      return `▸ Read: ${prof.ui}\n▸ Read: src/components/Header.tsx\n\n### Dostępność (WCAG 2.2 AA)\n\n- **1.3.1** — pola „Kod przystanku” i „Promień wyszukiwania” bez etykiet (\`${prof.ui}\`)\n- **1.4.3** — \`.btn-secondary\` ma kontrast 2,9:1, wymagane 4,5:1\n- **2.5.8** — miniatury galerii 18×18 px, wymagane 24×24 px\n- **4.1.2** — przycisk ulubionych w nagłówku bez nazwy dostępnej\n\nPoprawki są małe — łącznie ok. 2 h.`
    case 'seo':
      return `▸ Read: index.html\n▸ Bash: curl -s localhost:5173/robots.txt\n\n### SEO\n\n- brak \`<meta name="description">\` na stronach linii\n- brak \`sitemap.xml\` (skrypt \`scripts/build-sitemap.mjs\` nie jest podpięty do budowania)\n- dwa \`<h1>\` na stronie głównej\n- brak \`og:image\` — podglądy linków bez obrazka`
    case 'merge':
      return `## Plan poprawek przed wydaniem\n\n| # | Zadanie | Źródło | Ważność | Czas |\n|---|---|---|---|---|\n| 1 | Unieważnić token i przenieść do sekretów CI | bezpieczeństwo | krytyczna | 0,5 h |\n| 2 | Etykiety pól i kontrast przycisków | dostępność | wysoka | 2 h |\n| 3 | DOMPurify dla komunikatu o utrudnieniach | bezpieczeństwo | średnia | 1 h |\n| 4 | Aktualizacja 4 zależności | bezpieczeństwo | średnia | 0,5 h |\n| 5 | meta description, sitemap, jeden H1 | SEO | średnia | 2 h |\n\n**Razem:** ok. 6 h. Punkty 1–2 blokują wydanie.`
    case 'fix':
      return `▸ Edit: ${prof.change.file}\n\nPoprawka wprowadzona w \`${prof.change.file}\` (${prof.change.add.length} linie dodane, ${prof.change.del.length} usunięte). Minimalna zmiana, bez refaktoryzacji wokół.`
    case 'tests':
      return `▸ Write: ${prof.testFile}\n▸ Bash: ${prof.testCmd}\n\nDopisane 3 przypadki: puste ulubione, duplikaty, przekroczony limit przystanków.\n\nWynik: **23 testy przechodzą**, 0 nie przechodzi.`
    case 'docs':
      return `▸ Edit: .docs/ARCHITECTURE.md\n▸ Edit: README.md\n\nZaktualizowane:\n\n- \`.docs/ARCHITECTURE.md\` — opis przepływu danych po zmianie\n- \`README.md\` — sekcja o zmiennych środowiskowych`
    default:
      return `▸ Read: ${prof.main}\n\n### ${step.role}\n\n${step.prompt}\n\nWykonane dla celu: _${goal}_. Szczegóły w pliku przekazania.`
  }
}

const finishedRun = (
  pipelineId: string,
  projectId: string,
  goal: string,
  ago: number,
  failAt?: string
): PipelineRun => {
  const pipeline = DEFAULT_PIPELINES.find((p) => p.id === pipelineId) || DEFAULT_PIPELINES[0]
  const project = getProject(projectId)
  const id = hex(seeded(goal.length * 31 + ago), 8)
  let t = Date.now() - ago
  let failed = false
  const steps = pipeline.steps.map((step) => {
    if (failed) return { stepId: step.id, status: 'skipped' as const, output: '' }
    const startedAt = new Date(t).toISOString()
    t += 70_000 + (step.id.length % 4) * 25_000
    if (step.id === failAt) {
      failed = true
      return {
        stepId: step.id,
        status: 'failed' as const,
        output: `▸ Bash: ${PROFILES[stackOf(projectId)].testCmd}\n\n⚠ 2 testy nie przechodzą: \`slug jest unikalny w obrębie bloga\`, \`tytuł z polskimi znakami\`.\n\nPrzyczyna poza zakresem kroku — wymaga decyzji, czy zmieniamy regułę unikalności.`,
        startedAt,
        finishedAt: new Date(t).toISOString()
      }
    }
    return {
      stepId: step.id,
      status: 'done' as const,
      output: stepOutput(step, goal, project),
      startedAt,
      finishedAt: new Date(t).toISOString(),
      usage: stepUsageDemo(step)
    }
  })
  return {
    id,
    pipelineId,
    projectId,
    goal,
    status: failed ? 'failed' : 'done',
    startedAt: iso(ago),
    finishedAt: new Date(t).toISOString(),
    steps,
    handoffFile: `${project.path}/.skribly/runs/${id}/handoff.md`
  }
}

function stepUsageDemo(step: PipelineStep): UsageRow[] | undefined {
  if (step.agent !== 'claude' && step.agent !== 'codex') return undefined
  const size = (step.allowEdits ? 3 : 1) + (step.role.length % 4) / 4
  return [
    {
      agent: step.agent,
      model: step.agent === 'claude' ? 'claude-opus-5' : '',
      input: Math.round(2_400 * size),
      output: Math.round(6_100 * size),
      cacheWrite: step.agent === 'claude' ? Math.round(38_000 * size) : 0,
      cacheRead: Math.round(410_000 * size)
    }
  ]
}

function initialRuns(): PipelineRun[] {
  return [
    finishedRun('triple-audit', 'demo-web', 'Przegląd przed wydaniem 1.5.0', 26 * HOUR),
    finishedRun(
      'plan-build-review',
      'demo-api',
      '#2031 — filtrowanie odjazdów po statusie i dacie',
      3 * DAY + 2 * HOUR
    ),
    finishedRun('fix-test-docs', 'demo-notes', 'Slugi wpisów z polskimi znakami (API-18)', 4 * DAY + 5 * HOUR, 'tests')
  ]
}

const liveRuns = new Map<string, PipelineRun>()
const stoppedRuns = new Set<string>()
let runHistory: PipelineRun[] | undefined
let demoSchedules: AppSchedule[] = []
let demoSecrets: string[] = []
const history = (): PipelineRun[] => (runHistory ??= initialRuns())

function publishRun(run: PipelineRun): void {
  emitLocal('pipeline:update', clone(run))
  emitLocal('session:warnings', demoWarnings())
}

function finishRun(run: PipelineRun): void {
  liveRuns.delete(run.id)
  runHistory = [run, ...history().filter((r) => r.id !== run.id)].slice(0, 30)
  publishRun(run)
  markDemoDay(run.id, undefined)
}

async function runStep(run: PipelineRun, step: PipelineStep, project: Project): Promise<void> {
  const state = run.steps.find((s) => s.stepId === step.id)
  if (!state || state.status === 'done') return
  state.status = 'running'
  state.startedAt = iso()
  publishRun(run)
  const parts = stepOutput(step, run.goal, project).split(/\n(?=\n)/)
  await delay(900 + Math.random() * 1400)
  const emitParts = async (rest: string[]): Promise<boolean> => {
    if (!rest.length) return true
    if (stoppedRuns.has(run.id)) return false
    state.output += rest[0]
    publishRun(run)
    await delay(600 + Math.random() * 1100)
    return emitParts(rest.slice(1))
  }
  if (!(await emitParts(parts))) return
  if (stoppedRuns.has(run.id)) return
  state.status = 'done'
  state.finishedAt = iso()
  state.usage = stepUsageDemo(step)
  publishRun(run)
  markDemoDay(run.id, 'turn')
}

async function runPipeline(run: PipelineRun, pipeline: Pipeline, project: Project): Promise<void> {
  const stages = [...new Set(pipeline.steps.map((s) => s.stage))].toSorted((a, b) => a - b)
  const runStages = async (rest: number[]): Promise<boolean> => {
    if (!rest.length) return true
    if (stoppedRuns.has(run.id)) return false
    await Promise.all(pipeline.steps.filter((s) => s.stage === rest[0]).map((step) => runStep(run, step, project)))
    return runStages(rest.slice(1))
  }
  if (!(await runStages(stages))) return
  if (stoppedRuns.has(run.id)) return
  run.status = 'done'
  run.finishedAt = iso()
  finishRun(run)
}

const DIRECTORY = 'anthropic-plugin-directory'
const OFFICIAL = 'https://github.com/anthropics/claude-plugins-official'
const ALL_SURFACES = ['claude_code', 'cowork', 'claude_ai']

function plugin(
  name: string,
  title: string,
  description: string,
  repo: string,
  surfaces = ALL_SURFACES,
  extra: Partial<ClaudePlugin> = {}
): ClaudePlugin {
  return {
    id: `${name}@${DIRECTORY}`,
    name,
    title,
    description,
    marketplace: DIRECTORY,
    repo,
    surfaces,
    installed: false,
    enabled: false,
    ...extra
  }
}

const plugins: ClaudePlugin[] = [
  plugin(
    'superpowers',
    'Superpowers',
    'Podstawowa biblioteka skilli dla Claude Code: TDD, debugowanie, wzorce współpracy i sprawdzone techniki.',
    'https://github.com/obra/superpowers',
    ALL_SURFACES,
    { installed: true, enabled: true, scope: 'user', version: '5.0.2' }
  ),
  plugin(
    'frontend-design',
    'frontend-design',
    'Skill projektowania frontendu: interfejsy o wyrazistym charakterze zamiast generycznego wyglądu.',
    OFFICIAL,
    ALL_SURFACES,
    { installed: true, enabled: true, scope: 'user', version: '1.2.0' }
  ),
  plugin(
    'pr-review-toolkit',
    'pr-review-toolkit',
    'Agenci przeglądu PR: komentarze, testy, obsługa błędów, projekt typów, jakość i upraszczanie kodu.',
    OFFICIAL,
    ALL_SURFACES,
    { installed: true, enabled: true, scope: 'user', version: '1.0.4' }
  ),
  plugin(
    'context7',
    'context7',
    'Serwer MCP Upstash Context7 — aktualna dokumentacja bibliotek prosto w kontekście, bez lokalnej instalacji.',
    OFFICIAL,
    ALL_SURFACES,
    { installed: true, enabled: true, scope: 'project', version: '1.0.1' }
  ),
  plugin(
    'figma',
    'Figma',
    'Integracja z Figmą: pliki projektów, komponenty, tokeny i przekład projektów na kod.',
    'https://github.com/figma/mcp-server-guide',
    ALL_SURFACES,
    { installed: true, enabled: false, scope: 'project', version: '2.1.0' }
  ),
  plugin(
    'design',
    'Design',
    'Przyspiesza pracę projektową: krytyka, zarządzanie design systemem, UX writing, audyty dostępności, synteza badań i przekazanie do developmentu.',
    'https://github.com/anthropics/knowledge-work-plugins'
  ),
  plugin(
    'canva',
    'canva',
    'Tworzenie, edycja, przegląd, skalowanie i sprawdzanie zgodności z marką projektów w Canvie przez serwer MCP.',
    'https://github.com/canva-sdks/canva-skills'
  ),
  plugin(
    'feature-dev',
    'feature-dev',
    'Pełny przepływ tworzenia funkcji: agenci do eksploracji kodu, projektowania architektury i przeglądu jakości.',
    OFFICIAL
  ),
  plugin(
    'code-review',
    'code-review',
    'Automatyczny przegląd pull requestów przez kilku wyspecjalizowanych agentów z oceną pewności.',
    OFFICIAL
  ),
  plugin(
    'commit-commands',
    'commit-commands',
    'Proste polecenia do commitów, push i tworzenia pull requestów.',
    OFFICIAL
  ),
  plugin(
    'code-simplifier',
    'code-simplifier',
    'Agent upraszczający kod: czytelność, spójność i łatwość utrzymania bez zmiany działania.',
    OFFICIAL,
    ['claude_code', 'cowork']
  ),
  plugin(
    'security-guidance',
    'Security Guidance',
    'Przegląd bezpieczeństwa kodu pisanego przez Claude: ostrzeżenia przy edycji, przegląd diffu na koniec tury i recenzent commitów.',
    OFFICIAL,
    ['claude_code', 'cowork']
  ),
  plugin(
    'claude-security',
    'claude-security',
    'Głębokie skanowanie podatności własnego kodu w sesji Claude Code, z weryfikacją każdego znaleziska.',
    OFFICIAL
  ),
  plugin(
    'playwright',
    'playwright',
    'Serwer MCP Microsoftu do automatyzacji przeglądarki i testów end-to-end: strony, zrzuty, formularze.',
    OFFICIAL,
    ['claude_code', 'cowork']
  ),
  plugin(
    'github',
    'github',
    'Oficjalny serwer MCP GitHuba: zgłoszenia, pull requesty, przegląd kodu i wyszukiwanie w repozytoriach.',
    OFFICIAL
  ),
  plugin(
    'linear',
    'linear',
    'Integracja z Linear: tworzenie zgłoszeń, statusy, projekty i wyszukiwanie w przestrzeniach roboczych.',
    OFFICIAL
  ),
  plugin(
    'sentry',
    'sentry',
    'Wtyczka Sentry do debugowania — serwer MCP i skille do analizy błędów z produkcji.',
    'https://github.com/getsentry/plugin-claude'
  ),
  plugin(
    'supabase',
    'supabase',
    'Oficjalna wtyczka Supabase: zarządzanie projektem, baza danych, uwierzytelnianie, storage i Postgres.',
    'https://github.com/supabase-community/supabase-plugin'
  ),
  plugin(
    'vercel',
    'vercel',
    'Budowanie i wdrażanie aplikacji webowych oraz agentów na Vercelu.',
    'https://github.com/vercel/vercel-plugin'
  ),
  plugin(
    'notion',
    'notion',
    'Skille Notion i serwer MCP Notion w jednej wtyczce Claude Code.',
    'https://github.com/makenotion/claude-code-notion-plugin'
  ),
  plugin(
    'slack',
    'slack',
    'Narzędzia Slack: praca z przestrzenią roboczą przez serwer MCP i skille do tworzenia aplikacji Slack.',
    'https://github.com/slackapi/slack-mcp-plugin'
  ),
  plugin(
    'posthog',
    'posthog',
    'Analityka PostHog, flagi funkcji, eksperymenty i śledzenie błędów prosto z narzędzia AI.',
    'https://github.com/posthog/ai-plugin'
  ),
  plugin(
    'firecrawl',
    'firecrawl',
    'Pobieranie, przeszukiwanie i mapowanie stron WWW jednym poleceniem.',
    'https://github.com/firecrawl/firecrawl-claude-plugin'
  ),
  plugin(
    'skill-creator',
    'skill-creator',
    'Tworzenie nowych skilli, ulepszanie istniejących i mierzenie ich skuteczności.',
    OFFICIAL
  ),
  plugin(
    'claude-md-management',
    'claude-md-management',
    'Utrzymanie plików CLAUDE.md: audyt jakości, zapis wniosków z sesji, aktualna pamięć projektu.',
    OFFICIAL
  ),
  plugin(
    'claude-code-setup',
    'claude-code-setup',
    'Analiza repozytorium i rekomendacje automatyzacji Claude Code: hooki, skille, serwery MCP, subagenty.',
    OFFICIAL
  ),
  plugin(
    'hookify',
    'hookify',
    'Łatwe tworzenie hooków blokujących niechciane zachowania na podstawie wzorców z rozmowy.',
    OFFICIAL
  ),
  plugin(
    'plugin-dev',
    'plugin-dev',
    'Zestaw do tworzenia wtyczek: agenci, polecenia, hooki, integracje MCP i struktura wtyczki.',
    OFFICIAL
  ),
  plugin(
    'remotion',
    'Remotion',
    'Skille Remotion do tworzenia filmów w React: animacje, dźwięk, napisy, 3D.',
    'https://github.com/remotion-dev/claude-code-plugin'
  ),
  plugin(
    'expo',
    'expo',
    'Oficjalne skille Expo: budowanie, wdrażanie, aktualizacja i debugowanie aplikacji mobilnych.',
    'https://github.com/expo/skills'
  ),
  plugin(
    'engineering',
    'Engineering',
    'Przepływy inżynierskie: standupy, przegląd kodu, decyzje architektoniczne, obsługa incydentów i dokumentacja.',
    'https://github.com/anthropics/knowledge-work-plugins'
  ),
  plugin(
    'data',
    'Data',
    'Pisanie SQL, eksploracja danych, wizualizacje i dashboardy, które da się pokazać interesariuszom.',
    'https://github.com/anthropics/knowledge-work-plugins'
  )
]

const demoPlugins: ExtPluginInfo[] = [
  {
    name: 'sprint-panel',
    ok: true,
    problems: [],
    manifest: {
      name: 'sprint-panel',
      displayName: 'Sprint panel',
      version: '0.1.0',
      description: 'Pokazuje dni do końca sprintu jako element paska stanu.',
      apiVersion: '^1.0',
      main: 'lib/index.mjs',
      permissions: [
        { kind: 'files', paths: ['data'], write: true },
        { kind: 'network', hosts: ['api.example.com'] }
      ],
      contributes: {
        views: [],
        commands: [{ id: 'sprint.refresh', title: 'Odśwież sprint' }],
        settingsSections: [],
        taskHooks: [{ event: 'done' }],
        trackerHooks: [],
        pipelineSteps: [],
        auditRules: [],
        statusItems: [{ id: 'sprint.days', title: 'Dni do końca' }],
        languages: []
      }
    },
    enabled: false,
    changed: false,
    granted: [],
    running: false,
    log: []
  }
]

const pluginById = (id: string): ClaudePlugin => {
  const found = plugins.find((p) => p.id === id)
  if (!found) throw new Error(`Nie ma wtyczki ${id} w katalogu.`)
  return found
}

interface McpSeed {
  name: string
  agent: McpServer['agent']
  scope: PluginScope
  transport: string
  target: string
  file: (projectPath: string) => string
  enabled: boolean
  projectId?: string
}

let mcpSeeds: McpSeed[] = [
  {
    name: 'context7',
    agent: 'claude',
    scope: 'user',
    transport: 'http',
    target: 'https://mcp.context7.com/mcp',
    file: () => `${HOME}/.claude.json`,
    enabled: true
  },
  {
    name: 'playwright',
    agent: 'claude',
    scope: 'project',
    transport: 'stdio',
    target: 'npx @playwright/mcp@latest',
    file: (p) => `${p}/.mcp.json`,
    enabled: true
  },
  {
    name: 'postgres',
    agent: 'claude',
    scope: 'local',
    transport: 'stdio',
    target: 'npx -y @modelcontextprotocol/server-postgres postgresql://localhost/transit',
    file: () => `${HOME}/.claude.json`,
    enabled: false
  },
  {
    name: 'github',
    agent: 'codex',
    scope: 'user',
    transport: 'http',
    target: 'https://api.githubcopilot.com/mcp/',
    file: () => `${HOME}/.codex/config.toml`,
    enabled: true
  },
  {
    name: 'sentry',
    agent: 'codex',
    scope: 'user',
    transport: 'stdio',
    target: 'npx -y @sentry/mcp-server@latest',
    file: () => `${HOME}/.codex/config.toml`,
    enabled: false
  },
  {
    name: 'figma',
    agent: 'cursor',
    scope: 'user',
    transport: 'http',
    target: 'http://127.0.0.1:3845/mcp',
    file: () => `${HOME}/.cursor/mcp.json`,
    enabled: true
  },
  {
    name: 'chrome-devtools',
    agent: 'gemini',
    scope: 'user',
    transport: 'stdio',
    target: 'npx chrome-devtools-mcp@latest',
    file: () => `${HOME}/.gemini/settings.json`,
    enabled: true
  },
  {
    name: 'linear',
    agent: 'gemini',
    scope: 'project',
    transport: 'sse',
    target: 'https://mcp.linear.app/sse',
    file: (p) => `${p}/.gemini/settings.json`,
    enabled: true
  }
]

const mcpState = new Map<string, boolean>()
const mcpKey = (s: Pick<McpServer, 'agent' | 'scope' | 'file' | 'name'>) => `${s.agent}|${s.scope}|${s.file}|${s.name}`

function mcpFile(agent: McpAgent, scope: PluginScope): (projectPath: string) => string {
  if (agent === 'codex') return () => `${HOME}/.codex/config.toml`
  if (agent === 'claude') return scope === 'project' ? (p) => `${p}/.mcp.json` : () => `${HOME}/.claude.json`
  const dir = agent === 'cursor' ? '.cursor/mcp.json' : '.gemini/settings.json'
  return scope === 'user' ? () => `${HOME}/${dir}` : (p) => `${p}/${dir}`
}

function mcpServers(projectId?: string): McpServer[] {
  const project = findProject(projectId)
  return mcpSeeds
    .filter((s) => s.scope === 'user' || (project && (!s.projectId || s.projectId === project.id)))
    .map((s): McpServer => {
      const server: McpServer = {
        name: s.name,
        agent: s.agent,
        scope: s.scope,
        transport: s.transport,
        target: s.target,
        file: s.file(project?.path || HOME),
        enabled: s.enabled
      }
      server.enabled = mcpState.get(mcpKey(server)) ?? s.enabled
      return server
    })
    .toSorted((a, b) => a.agent.localeCompare(b.agent) || a.name.localeCompare(b.name))
}

function mcpTarget(spec: McpSpec): string {
  if (spec.transport === 'stdio') {
    if (!spec.command?.trim())
      throw new Error('Podaj polecenie serwera (np. npx -y @modelcontextprotocol/server-filesystem).')
    return [spec.command.trim(), ...(spec.args || [])].join(' ')
  }
  if (!spec.url || !/^https?:\/\//.test(spec.url))
    throw new Error('Podaj adres serwera zaczynający się od http:// albo https://.')
  return spec.url
}

let designFiles: DesignDownload[] = [
  {
    file: `${HOME}/Downloads/Skribly Design/tablica-ulubione-redesign.zip`,
    name: 'tablica-ulubione-redesign.zip',
    date: iso(2 * HOUR)
  },
  {
    file: `${HOME}/Downloads/Skribly Design/landing-tryb-offline.zip`,
    name: 'landing-tryb-offline.zip',
    date: iso(3 * DAY)
  }
]

const worktrees = new Map<string, Worktree[]>()

function worktreesOf(project: Project): Worktree[] {
  let list = worktrees.get(project.id)
  if (!list) {
    const r = repoOf(project.id)
    const tipOf = (branch: string) => r.log.find((c) => c.refs.includes(branch))?.hash || r.log[0]?.hash || hex()
    list = [{ path: project.path, branch: r.status.branch, head: tipOf(r.status.branch), main: true }]
    if (project.id === 'demo-web') {
      for (const branch of ['fix/WEB-150-wcag-formularze', 'feature/WEB-147-galeria']) {
        list.push({
          path: worktreePath(project, branch),
          branch,
          head: tipOf(branch),
          main: false,
          locked: branch.includes('147')
        })
      }
    }
    worktrees.set(project.id, list)
  }
  return list
}

function worktreePath(project: Project, branch: string): string {
  return `${settings.worktreesDir || `${HOME}/Projekty/.worktrees`}/${project.name}/${branch.replace(/[\\/]+/g, '-')}`
}

function createWorktree(project: Project, branch: string, base?: string): Worktree {
  const list = worktreesOf(project)
  const taken = list.find((w) => w.branch === branch)
  if (taken) {
    if (!taken.main) return taken
    throw new Error(`Gałąź ${branch} jest już otwarta w ${taken.path}.`)
  }
  const r = repoOf(project.id)
  if (!r.local.includes(branch)) r.local.push(branch)
  const head =
    r.log.find((c) => c.refs.includes(base || project.config.baseBranch || 'main'))?.hash || r.log[0]?.hash || hex()
  const tree: Worktree = { path: worktreePath(project, branch), branch, head, main: false }
  list.push(tree)
  return tree
}

function usageDays(): UsageReport {
  const rand = seeded(7)
  const days: UsageDay[] = []
  const today = localDay(Date.now())
  for (const [i, date] of lastDays(14, today).entries()) {
    const back = 13 - i
    const weekday = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))).getDay()
    const scale = (weekday === 0 || weekday === 6 ? 0.25 : 1) * (back === 0 ? 0.55 : 1)
    const claude = (model: string, share: number): UsageRow => {
      const output = Math.round((60_000 + rand() * 300_000) * scale * share)
      return {
        agent: 'claude',
        model,
        input: Math.round(output * 0.002),
        output,
        cacheWrite: Math.round(output * 4),
        cacheRead: Math.round(output * 150),
        write1h: Math.round(output * 3)
      }
    }
    const codexOutput = Math.round((20_000 + rand() * 120_000) * scale)
    const copilotOutput = Math.round((8_000 + rand() * 50_000) * scale)
    days.push({
      date,
      sessions: Math.max(1, Math.round((3 + rand() * 11) * scale)),
      rows: [
        claude('claude-opus-5-5', 0.6),
        claude('claude-sonnet-5-5', 0.4),
        {
          agent: 'codex',
          model: 'gpt-5.6-luna',
          input: Math.round(codexOutput * 3),
          output: codexOutput,
          cacheWrite: 0,
          cacheRead: Math.round(codexOutput * 40)
        },
        {
          agent: 'copilot',
          model: 'gpt-5-mini',
          input: Math.round(copilotOutput * 2),
          output: copilotOutput,
          cacheWrite: Math.round(copilotOutput * 2),
          cacheRead: Math.round(copilotOutput * 60),
          premium: Math.max(1, Math.round(copilotOutput / 4000))
        }
      ]
    })
  }
  return {
    days,
    timeZone: zoneName(),
    sources: [
      { agent: 'claude', folders: ['~/.claude/projects'], files: 120 },
      { agent: 'codex', folders: ['~/.codex/sessions'], files: 9 },
      { agent: 'copilot', folders: ['~/.copilot/session-state'], files: 14 }
    ]
  }
}

const historyMessagesDemo = (session: HistorySession): TranscriptMessage[] => [
  { role: 'user', text: session.title || 'Popraw testy logowania.' },
  { role: 'agent', text: 'Poprawiłem dwa testy i uruchomiłem cały zestaw. Wszystko przechodzi.' }
]

function historyDemo(): HistoryResult {
  const rand = seeded(23)
  const h = (k: number): string =>
    Math.floor(rand() * 16 ** k)
      .toString(16)
      .padStart(k, '0')
  const uuid = (n: number): string => {
    return `${h(8)}-${h(4)}-4${h(3)}-8${h(3)}-${h(12)}${n % 10}`.slice(0, 36)
  }
  const rows: Array<[AgentId, number, string, string, number, number, string, boolean]> = [
    [
      'claude',
      0,
      'Napraw test logowania, który pada na CI po zmianie sesji',
      'feature/WEB-136-logowanie',
      38,
      61,
      'web',
      true
    ],
    ['codex', 0, 'Dodaj ponawianie do zadania pobierania feedu GTFS', 'develop', 95, 22, 'api', true],
    [
      'claude',
      1,
      'Wyjaśnij, dlaczego ulubione gubią kolejność po odświeżeniu',
      'feature/WEB-134-kolejnosc',
      140,
      47,
      'web',
      true
    ],
    ['copilot', 1, 'Zaproponuj podział modułu importu GTFS na mniejsze pliki', 'develop', 200, 15, 'api', true],
    ['claude', 2, 'Przejrzyj migracje przed wdrożeniem i wypisz ryzykowne', 'develop', 300, 34, 'api', true],
    ['codex', 3, 'Przepisz walidację formularza ustawień na zod', 'feature/WEB-131-formularz', 410, 52, 'web', true],
    ['claude', 5, 'Napisz testy dla wyliczania czasu dojścia', 'main', 520, 28, 'web', true],
    ['copilot', 6, 'Co robi skrypt release.sh i czy można go uprościć', 'main', 610, 9, 'web', true],
    ['codex', 9, 'Zmień nazwy zmiennych środowiskowych w konfiguracji', 'develop', 700, 18, 'api', true],
    ['claude', 12, 'Zbadaj wolne zapytanie w widoku listy odjazdów', 'develop', 800, 73, 'api', true],
    ['claude', 20, 'Stary eksperyment z przepisaniem panelu na widgety', 'spike/widgety', 900, 41, 'usuniety', true]
  ]
  const sessions: HistorySession[] = rows.map(
    ([agent, daysAgo, title, branch, minutesAgo, minutes, project, exists], i) => {
      const owner = project === 'web' ? projects[0] : project === 'api' ? projects[1] : undefined
      const cwd = owner ? owner.path : `${HOME}/Projekty/eksperymenty/widgety`
      const endedAt = Date.now() - daysAgo * DAY - minutesAgo * 60_000
      const id = uuid(i)
      const tokenBase = Math.round(40_000 + rand() * 900_000)
      const session: HistorySession = {
        key: `${agent}:${id}`,
        agent,
        id,
        cwd,
        exists: exists && Boolean(owner),
        project: owner ? owner.path : cwd,
        projectName: owner ? owner.name : 'widgety',
        branch,
        startedAt: endedAt - minutes * 60_000,
        endedAt,
        title: i === 7 ? '' : title,
        resume: true
      }
      if (daysAgo <= 13 && agent !== 'copilot')
        session.tokens = {
          input: Math.round(tokenBase * 0.01),
          output: Math.round(tokenBase * 0.12),
          cacheWrite: Math.round(tokenBase * 0.2),
          cacheRead: tokenBase
        }
      return session
    }
  )
  return {
    sessions,
    unread: AGENTS.map((a) => a.id).filter((id) => !['claude', 'codex', 'copilot'].includes(id)),
    truncated: false
  }
}

const costPair = () => ({ today: emptyCost(), month: emptyCost() })

function usageBoardDemo(requested: number): UsageBoard {
  const period = (BOARD_PERIODS as readonly number[]).includes(requested) ? requested : DEFAULT_PERIOD
  const rand = seeded(11)
  const keys = lastDays(period, localDay(Date.now()))
  const rows: UsageBoardRow[] = []
  const agents: UsageAgent[] = ['claude', 'codex', 'copilot']
  for (const date of keys) {
    for (const p of projects.slice(0, 3)) {
      for (const agent of agents) {
        if (rand() < 0.45) continue
        const output = Math.round(20_000 + rand() * 160_000)
        const scale = agent === 'claude' ? 1 : agent === 'codex' ? 0.5 : 0.3
        const model =
          agent === 'claude'
            ? rand() < 0.65
              ? 'claude-opus-5-5'
              : 'claude-sonnet-5-5'
            : agent === 'codex'
              ? 'gpt-5.6-luna'
              : 'claude-sonnet-4.5'
        rows.push({
          date,
          agent,
          model,
          ...(agent === 'claude' ? { write1h: Math.round(output * 3 * scale) } : {}),
          ...(agent === 'copilot' ? { premium: Math.max(1, Math.round(output / 8000)) } : {}),
          project: p.path,
          projectName: p.name,
          input: Math.round(output * (agent === 'claude' ? 0.002 : 2) * scale),
          output: Math.round(output * scale),
          cacheWrite: agent === 'codex' ? 0 : Math.round(output * 4 * scale),
          cacheRead: Math.round(output * 120 * scale)
        })
      }
    }
  }
  const records: Record<string, number> = { claude: 0, codex: 0, copilot: 0 }
  for (const row of rows) records[row.agent]++
  const sources: UsageSource[] = [
    { agent: 'claude', folders: ['~/.claude/projects'], files: 120 },
    { agent: 'codex', folders: ['~/.codex/sessions'], files: 9 },
    { agent: 'copilot', folders: ['~/.copilot/session-state'], files: 14 }
  ]
  return {
    period,
    from: keys[0],
    to: keys[keys.length - 1],
    timeZone: zoneName(),
    rows,
    coverage: buildCoverage(
      [
        'claude',
        'codex',
        'cursor',
        'gemini',
        'opencode',
        'aider',
        'copilot',
        'amp',
        'droid',
        'qwen',
        'goose',
        'crush',
        'kimi',
        'grok',
        'antigravity'
      ],
      { records, sources }
    )
  }
}

function fill(sim: Sim, beats: Beat[]): void {
  for (const beat of beats) write(sim, beat.text)
}

function preload(): void {
  const web = getProject('demo-web')
  const api = getProject('demo-api')
  const notesApi = getProject('demo-notes')

  const impl = createSim(
    {
      id: 'demo-impl',
      kind: 'claude',
      cwd: web.path,
      projectId: web.id,
      taskKey: 'WEB-142',
      title: 'WEB-142 · claude',
      name: demoHas('long') ? 'impl-synchronizacja-ulubionych-przystankow-miedzy-urzadzeniami-i-kody' : 'impl'
    },
    47 * MIN
  )
  const implPrompt = '/task WEB-142'
  write(impl, `${CLAUDE.banner(impl.info)}\n\n${CLAUDE.user(implPrompt)}\n`)
  fill(impl, compile(CLAUDE, FAVORITES_SCENARIO, impl.info))
  impl.info.status = 'done'
  impl.info.seen = false
  marks[impl.info.id] = {
    reason: 'done',
    since: Date.now() - 9 * MIN,
    line: meaningLine(screenLines(impl.buffer).slice(-30)),
    seen: false
  }

  const reviewer = createSim(
    {
      id: 'demo-reviewer',
      kind: 'claude',
      cwd: web.path,
      projectId: web.id,
      taskKey: 'WEB-147',
      title: 'Przegląd WEB-147',
      name: 'reviewer',
      worktree: 'feature/WEB-147-galeria'
    },
    2 * HOUR
  )
  const review: Scenario = {
    acts: [
      {
        k: 'bash',
        cmd: 'git diff main...HEAD --stat',
        out: [
          ' src/components/StopGallery.tsx        | 148 ++++++++++++++++++',
          ' src/components/StopGallery.module.css |  61 ++++++++',
          ' src/pages/Stop.tsx                    |   9 +-',
          ' 3 files changed, 214 insertions(+), 4 deletions(-)'
        ]
      },
      { k: 'read', file: 'src/components/StopGallery.tsx', lines: 148 },
      {
        k: 'say',
        text: 'Przegląd WEB-147 — od najpoważniejszych:\n\n  1. StopGallery.tsx:88 — lightbox bez pułapki fokusu, Tab ucieka pod spód (WCAG 2.4.3)\n  2. StopGallery.tsx:41 — miniatury 18×18 px, wymagane 24×24 px (WCAG 2.5.8)\n  3. StopGallery.tsx:112 — Esc zamyka, ale fokus nie wraca do miniatury\n  4. Drobne: nieużywany import useMemo'
      }
    ],
    ask: 'Wpisać te uwagi jako komentarz do MR !88?'
  }
  write(
    reviewer,
    `${CLAUDE.banner(reviewer.info)}\n\n${CLAUDE.user('/review — porównaj z main i sprawdź dostępność galerii')}\n`
  )
  fill(reviewer, compile(CLAUDE, review, reviewer.info))
  reviewer.info.status = 'idle'

  const codex = createSim(
    { id: 'demo-codex', kind: 'codex', cwd: api.path, projectId: api.id, taskKey: '2047', title: '2047 · codex' },
    12 * MIN
  )
  const codexBeats = compile(CODEX, EXPORT_SCENARIO, codex.info)
  write(codex, `${CODEX.banner(codex.info)}\n\n${CODEX.user('$task 2047')}\n`)
  fill(codex, codexBeats.slice(0, 3))
  codex.info.status = 'working'
  void play(codex, codexBeats.slice(3), 2.2)

  const gemini = createSim(
    { id: 'demo-gemini', kind: 'gemini', cwd: notesApi.path, projectId: notesApi.id, title: 'Gemini CLI' },
    6 * MIN
  )
  const geminiBeats = compile(GEMINI, NOTES_SCENARIO, gemini.info)
  write(
    gemini,
    `${GEMINI.banner(gemini.info)}\n\n${GEMINI.user('Przenieś walidację formularza wpisu (API-21) do FormRequest i uruchom testy.')}\n`
  )
  fill(gemini, geminiBeats.slice(0, 1))
  gemini.info.status = 'working'
  void play(gemini, geminiBeats.slice(1), 4.5)

  const shell = createSim(
    { id: 'demo-shell', kind: 'shell', cwd: web.path, projectId: web.id, title: 'transit-board · dev' },
    52 * MIN
  )
  write(shell, `${SHELL.banner(shell.info)}\n${SHELL.prompt(shell.info)}npm run dev\n${VITE_DEV}`)
  shell.info.status = 'idle'
}

function preloadFailed(): void {
  const web = getProject('demo-web')
  const cursor = createSim(
    {
      id: 'demo-cursor',
      kind: 'cursor',
      cwd: web.path,
      projectId: web.id,
      taskKey: 'WEB-150',
      title: 'WEB-150 · cursor'
    },
    31 * MIN
  )
  write(
    cursor,
    `${gray('cursor-agent')}\n\n> Popraw etykiety pól formularza ustawień i kontrast przycisków (WEB-150)\n\n  Czytam src/pages/Settings.tsx\n  Edytuję src/components/SettingsForm.tsx\n\nBłąd: żądanie do modelu nie powiodło się (429: przekroczony limit zapytań). Spróbuj ponownie za kilka minut.\n`
  )
  cursor.info.exitCode = 1
  cursor.info.status = 'exited'
  cursor.info.seen = false
  marks[cursor.info.id] = {
    reason: 'failed',
    since: Date.now() - 26 * MIN,
    line: 'Błąd: żądanie do modelu nie powiodło się (429: przekroczony limit zapytań). Spróbuj ponownie za kilka minut.',
    seen: false
  }
}

preload()
preloadFailed()

interface MockContainer extends DockerContainer {
  startedAt: number
}

function mockCompose(
  project: string,
  dir: string,
  service: string,
  image: string,
  opts: Partial<MockContainer> = {}
): MockContainer {
  const id = hex(Math.random, 12)
  return {
    id,
    name: `${project}-${service}-1`,
    image,
    state: 'running',
    status: '',
    ports: [],
    project,
    service,
    workingDir: dir,
    configFiles: [`${dir}/${project === 'api-django' ? 'compose.yaml' : 'docker-compose.yml'}`],
    startedAt: Date.now() - 3 * HOUR,
    ...opts
  }
}

const P_WEB = `${HOME}/Projekty/transit-board`
const P_API = `${HOME}/Projekty/api-django`
const P_NOTES = `${HOME}/Projekty/notes-api`

let dockerList: MockContainer[] = [
  mockCompose('transit-board', P_WEB, 'web', 'node:20-alpine', {
    ports: [{ ip: '0.0.0.0', hostPort: 5173, containerPort: 5173, proto: 'tcp' }],
    startedAt: Date.now() - 47 * MIN
  }),
  mockCompose('transit-board', P_WEB, 'nginx', 'nginx:1.27-alpine', {
    ports: [{ ip: '0.0.0.0', hostPort: 8080, containerPort: 80, proto: 'tcp' }],
    startedAt: Date.now() - 47 * MIN
  }),
  mockCompose('transit-board', P_WEB, 'redis', 'redis:7.4-alpine', {
    ports: [{ ip: '127.0.0.1', hostPort: 6379, containerPort: 6379, proto: 'tcp' }],
    health: 'healthy',
    startedAt: Date.now() - 47 * MIN
  }),
  mockCompose('api-django', P_API, 'api', 'api-django-api:latest', {
    ports: [{ ip: '0.0.0.0', hostPort: 8000, containerPort: 8000, proto: 'tcp' }],
    health: 'healthy',
    startedAt: Date.now() - 2 * HOUR
  }),
  mockCompose('api-django', P_API, 'mysql', 'mysql:8.4', {
    ports: [{ ip: '127.0.0.1', hostPort: 3306, containerPort: 3306, proto: 'tcp' }],
    health: 'healthy',
    startedAt: Date.now() - 2 * HOUR
  }),
  mockCompose('api-django', P_API, 'redis', 'redis:7.4-alpine', { startedAt: Date.now() - 2 * HOUR }),
  mockCompose('api-django', P_API, 'worker', 'api-django-api:latest', {
    state: 'restarting',
    exitCode: 1,
    startedAt: Date.now() - 20_000
  }),
  mockCompose('notes-api', P_NOTES, 'nginx', 'nginx:1.27-alpine', {
    ports: [{ ip: '0.0.0.0', hostPort: 8081, containerPort: 80, proto: 'tcp' }],
    startedAt: Date.now() - DAY
  }),
  mockCompose('notes-api', P_NOTES, 'php-fpm', 'notes-api-php:8.3-fpm', {
    health: 'healthy',
    startedAt: Date.now() - DAY
  }),
  mockCompose('notes-api', P_NOTES, 'mysql', 'mysql:8.0', {
    ports: [{ ip: '127.0.0.1', hostPort: 3307, containerPort: 3306, proto: 'tcp' }],
    health: 'healthy',
    startedAt: Date.now() - DAY
  }),
  mockCompose('notes-api', P_NOTES, 'mailpit', 'axllent/mailpit:v1.20', {
    state: 'exited',
    exitCode: 0,
    ports: [],
    startedAt: Date.now() - 2 * DAY
  }),
  {
    id: hex(Math.random, 12),
    name: 'portainer',
    image: 'portainer/portainer-ce:2.21',
    state: 'running',
    status: '',
    ports: [{ ip: '0.0.0.0', hostPort: 9443, containerPort: 9443, proto: 'tcp' }],
    startedAt: Date.now() - 5 * DAY
  },
  {
    id: hex(Math.random, 12),
    name: 'stary-postgres',
    image: 'postgres:13',
    state: 'exited',
    status: '',
    exitCode: 137,
    ports: [],
    startedAt: Date.now() - 9 * DAY
  }
]

const dur = (ms: number): string => {
  const s = Math.max(1, Math.round(ms / 1000))
  if (s < 60) return `${s} seconds`
  if (s < 3600) return Math.round(s / 60) === 1 ? 'About a minute' : `${Math.round(s / 60)} minutes`
  if (s < 86400) return Math.round(s / 3600) === 1 ? 'About an hour' : `${Math.round(s / 3600)} hours`
  return `${Math.round(s / 86400)} days`
}

function mockStatus(c: MockContainer): DockerContainer {
  const { startedAt, ...rest } = c
  const age = dur(Date.now() - startedAt)
  const health =
    c.health === 'healthy'
      ? ' (healthy)'
      : c.health === 'unhealthy'
        ? ' (unhealthy)'
        : c.health === 'starting'
          ? ' (health: starting)'
          : ''
  const status =
    c.state === 'running'
      ? `Up ${age}${health}`
      : c.state === 'paused'
        ? `Up ${age} (Paused)`
        : c.state === 'restarting'
          ? `Restarting (${c.exitCode ?? 1}) ${dur(Date.now() - startedAt)} ago`
          : c.state === 'created'
            ? 'Created'
            : `Exited (${c.exitCode ?? 0}) ${age} ago`
  const finishedAgo = c.state === 'exited' ? Math.round((Date.now() - startedAt) / 1000) : undefined
  return {
    ...rest,
    status,
    ...(finishedAgo !== undefined ? { finishedAgo } : {}),
    runningFor: `${dur(Date.now() - startedAt - HOUR)} ago`
  }
}

const dockerSnapshot = (): DockerContainer[] => dockerList.map(mockStatus)
let dockerAlertList: DockerAlert[] = []
let dockerTimer: ReturnType<typeof setInterval> | undefined

function dockerChanged(): void {
  const containers = dockerSnapshot()
  emitLocal('docker:changed', { containers, problems: containers.filter(isProblem).length, available: true })
}

function dockerRaise(kind: DockerAlert['kind'], c: MockContainer, exitCode?: number): void {
  if (!(settings.docker?.notifyOn || []).includes(kind)) return
  const alert = makeAlert(kind, { id: c.id, name: c.name, project: c.project }, Date.now(), { exitCode, restarts: 4 })
  dockerAlertList = [alert, ...dockerAlertList].slice(0, 50)
  emitLocal('docker:alert', alert)
}

function dockerSimulate(): void {
  if (dockerTimer) return
  let tickNo = 0
  dockerTimer = setInterval(() => {
    tickNo++
    const worker = dockerList.find((c) => c.service === 'worker')
    if (worker && worker.state !== 'exited' && worker.state !== 'paused') {
      worker.state = worker.state === 'restarting' ? 'running' : 'restarting'
      worker.startedAt = Date.now()
      if (tickNo % 9 === 3) dockerRaise('restart-loop', worker)
    }
    const php = dockerList.find((c) => c.service === 'php-fpm')
    if (php && tickNo % 13 === 8) {
      php.health = 'unhealthy'
      dockerRaise('unhealthy', php)
    } else if (php && php.health === 'unhealthy' && tickNo % 13 === 11) php.health = 'healthy'
    dockerChanged()
  }, 5000)
}

function dockerFind(id: string): MockContainer {
  const c = dockerList.find((x) => x.id === id || x.name === id)
  if (!c) throw new Error(`Nie ma kontenera ${id}.`)
  return c
}

function dockerLogText(c: MockContainer, n: number): string {
  const lines: string[] = []
  const t0 = Date.now() - n * 1500
  const ts = (i: number) => new Date(t0 + i * 1500).toISOString()
  for (let i = 0; i < n; i++) {
    let line: string
    if (c.service === 'worker') {
      const k = i % 6
      line =
        k === 0
          ? '[INFO/MainProcess] Connected to redis://redis:6379/0'
          : k === 1
            ? '[INFO/MainProcess] celery@worker ready.'
            : k === 2
              ? "[ERROR/MainProcess] Received unregistered task of type 'notifications.tasks.send_digest'."
              : k === 3
                ? 'Traceback (most recent call last):'
                : k === 4
                  ? '  File "/app/notifications/tasks.py", line 12, in <module>\n    from .cache import digest_cache'
                  : "ModuleNotFoundError: No module named 'notifications.cache'"
    } else if (c.image.startsWith('nginx'))
      line = `172.18.0.1 - - "GET /${['', 'api/odjazdy', 'assets/index.js', 'favicon.ico'][i % 4]} HTTP/1.1" ${i % 17 === 5 ? 502 : 200} ${400 + ((i * 37) % 900)} "-" "Mozilla/5.0"`
    else if (c.image.startsWith('mysql'))
      line =
        i % 9 === 0
          ? "[Warning] [MY-010055] [Server] IP address '172.18.0.6' could not be resolved"
          : '[System] [MY-010931] [Server] /usr/sbin/mysqld: ready for connections. port: 3306'
    else if (c.image.startsWith('redis'))
      line = `1:M ${new Date(t0 + i * 1500).toUTCString().slice(5, 25)} * ${i % 3 ? 'Background saving terminated with success' : '100 changes in 300 seconds. Saving...'}`
    else if (c.service === 'php-fpm')
      line =
        i % 11 === 4
          ? 'WARNING: [pool www] server reached pm.max_children setting (5), consider raising it'
          : `NOTICE: [pool www] child ${120 + i} started`
    else if (c.service === 'web')
      line =
        i === 0
          ? 'VITE v6.0.7  ready in 412 ms'
          : `[vite] hmr update /src/${['App.tsx', 'pages/Favorites.tsx', 'components/StopGallery.tsx'][i % 3]}`
    else line = `[app] request ${i} handled in ${8 + ((i * 13) % 90)} ms`
    lines.push(`${ts(i)} ${line}`)
  }
  return lines.join('\n') + '\n'
}

const dockerApi: { [K in keyof Api as K extends `docker${string}` ? K : never]: Api[K] } = {
  async dockerInfo() {
    await tick()
    dockerSimulate()
    return {
      installed: true,
      running: true,
      path: '/usr/local/bin/docker',
      clientVersion: '27.3.1',
      serverVersion: '27.3.1',
      context: settings.docker?.host || settings.docker?.context || 'orbstack',
      os: 'OrbStack',
      engines: ['OrbStack', 'Docker Desktop']
    }
  },
  async dockerStart() {
    await tick()
    return 'Uruchamiam OrbStack…'
  },
  async dockerContainers() {
    await tick(80, 200)
    dockerSimulate()
    return dockerSnapshot()
  },
  async dockerStats() {
    await tick(600, 1100)
    return dockerList
      .filter((c) => c.state === 'running')
      .map((c) => {
        const mem = c.image.startsWith('mysql')
          ? 380 + Math.random() * 60
          : c.image.startsWith('node')
            ? 160 + Math.random() * 40
            : 12 + Math.random() * 60
        return {
          id: c.id,
          name: c.name,
          cpu: c.service === 'worker' ? 85 + Math.random() * 10 : Math.random() * (c.service === 'api' ? 12 : 3),
          memUsage: `${mem.toFixed(1)}MiB / 7.66GiB`,
          memPerc: (mem / 7843) * 100,
          netIO: '1.2MB / 840kB',
          blockIO: '4.1MB / 0B',
          pids: 4 + Math.floor(Math.random() * 20)
        }
      })
  },
  async dockerAction(id, action) {
    await tick(300, 700)
    const c = dockerFind(id)
    if (action === 'remove') dockerList = dockerList.filter((x) => x !== c)
    else if (action === 'stop') Object.assign(c, { state: 'exited', exitCode: 0, startedAt: Date.now() })
    else if (action === 'pause') c.state = 'paused'
    else if (action === 'unpause') c.state = 'running'
    else
      Object.assign(c, {
        state: c.service === 'worker' ? 'restarting' : 'running',
        exitCode: c.service === 'worker' ? 1 : undefined,
        startedAt: Date.now(),
        ...(c.health === 'unhealthy' ? { health: 'healthy' } : {})
      })
    dockerChanged()
  },
  async dockerLogs(id, tail = 200) {
    await tick(150, 350)
    return dockerLogText(dockerFind(id), Math.min(tail, 400))
  },
  async dockerTerminal(id, mode, projectId) {
    await tick()
    const c = dockerFind(id)
    const project = findProject(projectId) || projects.find((p) => p.path === c.workingDir)
    const sim = createSim({
      kind: 'shell',
      cwd: project?.path || HOME,
      projectId: project?.id,
      title: mode === 'logs' ? `Logi: ${c.name}` : `Powłoka: ${c.name}`
    })
    void boot(sim).then(async () => {
      await delay(300)
      if (mode === 'logs') {
        write(sim, `docker logs -f --tail 200 ${c.id}\n${dockerLogText(c, 40)}`)
        setStatus(sim, 'working')
      } else {
        write(sim, `docker exec -it ${c.id} sh\n${gray(`root@${c.id}:/app# `)}`)
      }
      return sim
    })
    return clone(sim.info)
  },
  async dockerFix(id, opts) {
    await tick(300, 600)
    const c = dockerFind(id)
    const project = findProject(opts?.projectId) || projects.find((p) => p.path === c.workingDir)
    const kind = opts?.agent || settings.defaultAgent
    const prompt = `Kontener Dockera „${c.name}” (compose: ${c.project || '—'}) ma problem. Zdiagnozuj przyczynę na podstawie logów:\n\n${dockerLogText(c, 12)}`
    const sim = createSim({ kind, cwd: project?.path || HOME, projectId: project?.id, title: `Diagnoza: ${c.name}` })
    void boot(sim, prompt)
    return clone(sim.info)
  },
  async dockerComposeFiles(projectId) {
    await tick()
    const p = getProject(projectId)
    if (p.id === 'demo-api')
      return [
        { file: 'compose.yaml', path: `${p.path}/compose.yaml`, project: 'api-django' },
        { file: 'compose.override.yaml', path: `${p.path}/compose.override.yaml`, project: 'api-django' }
      ]
    if (p.id === 'demo-web' || p.id === 'demo-notes')
      return [{ file: 'docker-compose.yml', path: `${p.path}/docker-compose.yml`, project: p.name }]
    return []
  },
  async dockerCompose(target, action) {
    await tick(action === 'up' || action === 'pull' ? 1200 : 500, action === 'up' || action === 'pull' ? 2200 : 900)
    const project = target.project || ''
    const list = dockerList.filter((c) => c.project === project)
    if (action === 'ps') {
      return [
        'NAME                 IMAGE                 SERVICE   STATUS',
        ...list
          .map(mockStatus)
          .map((c) => `${c.name.padEnd(20)} ${c.image.padEnd(21)} ${(c.service || '').padEnd(9)} ${c.status}`)
      ].join('\n')
    }
    if (action === 'down') dockerList = dockerList.filter((c) => c.project !== project)
    if (action === 'stop')
      list.forEach((c) => Object.assign(c, { state: 'exited', exitCode: 0, startedAt: Date.now() }))
    if (action === 'restart' || action === 'up')
      list.forEach((c) =>
        Object.assign(c, { state: c.service === 'worker' ? 'restarting' : 'running', startedAt: Date.now() })
      )
    dockerChanged()
    if (action === 'pull') return list.map((c) => ` ✔ ${c.service} Pulled`).join('\n')
    return list
      .map(
        (c) => ` ✔ Container ${c.name}  ${action === 'down' ? 'Removed' : action === 'stop' ? 'Stopped' : 'Started'}`
      )
      .join('\n')
  },
  async dockerImages() {
    await tick()
    const seen = new Set<string>()
    const out: DockerImage[] = []
    for (const c of dockerList) {
      const [repository, tag = 'latest'] = c.image.split(':')
      if (seen.has(c.image)) continue
      seen.add(c.image)
      out.push({
        id: `sha256:${hex(Math.random, 12)}`,
        repository,
        tag,
        size: `${Math.round(40 + Math.random() * 600)}MB`,
        createdSince: `${1 + Math.floor(Math.random() * 6)} weeks ago`
      })
    }
    out.push({
      id: `sha256:${hex(Math.random, 12)}`,
      repository: '<none>',
      tag: '<none>',
      size: '1.21GB',
      createdSince: '3 days ago'
    })
    return out
  },
  async dockerImagesPrune(all) {
    await tick(600, 1200)
    return `Total reclaimed space: ${all ? '3.4GB' : '1.21GB'}`
  },
  async dockerVolumes() {
    await tick()
    return [
      'api-django_mysql-data',
      'api-django_redis-data',
      'notes-api_mysql-data',
      'notes-api_uploads',
      'transit-board_node_modules',
      'portainer_data'
    ].map((name) => ({ name, driver: 'local', mountpoint: `/var/lib/docker/volumes/${name}/_data` }))
  },
  async dockerContexts() {
    await tick()
    const chosen = settings.docker?.context || 'orbstack'
    return [
      {
        name: 'orbstack',
        current: chosen === 'orbstack',
        endpoint: `unix://${HOME}/.orbstack/run/docker.sock`,
        description: 'OrbStack'
      },
      {
        name: 'desktop-linux',
        current: chosen === 'desktop-linux',
        endpoint: `unix://${HOME}/.docker/run/docker.sock`,
        description: 'Docker Desktop'
      },
      {
        name: 'serwer-ci',
        current: chosen === 'serwer-ci',
        endpoint: 'ssh://deploy@ci.example.com',
        description: 'Serwer CI'
      }
    ]
  },
  async dockerAlerts() {
    await tick()
    if (!dockerAlertList.length) {
      const worker = dockerList.find((c) => c.service === 'worker')
      if (worker)
        dockerAlertList = [
          makeAlert('restart-loop', worker, Date.now() - 6 * MIN, { restarts: 5 }),
          makeAlert('crash', worker, Date.now() - 9 * MIN, { exitCode: 1 })
        ]
    }
    return clone(dockerAlertList)
  },
  async dockerAlertsClear() {
    await tick()
    dockerAlertList = []
  }
}

const visualBaselines = new Set<string>()

const mockTrackerReporting = new Set<string>()
const mockTrackerMessages = new Set<string>()
const mockWorkRecords = new Map<string, WorkRecordMode>()

export const mockApi: Api = {
  ...dockerApi,
  ...createVcsMockApi(() => mockApi),
  async appInfo() {
    await tick()
    const ua = navigator.userAgent
    return {
      version: APP_VERSION,
      platform: ua.includes('Mac') ? 'darwin' : ua.includes('Win') ? 'win32' : 'linux',
      arch: 'arm64',
      dataDir: DATA_DIR,
      demo: true
    }
  },
  async settingsGet() {
    await tick()
    return clone(settings)
  },
  async agentPolicy() {
    await tick()
    return clone(EMPTY_SNAPSHOT)
  },
  async agentPolicySetMachine() {
    await tick()
    return clone(EMPTY_SNAPSHOT)
  },
  async settingsSet(patch) {
    await tick()
    settings = { ...settings, ...patch }
    settings.accessibility = normalizeAccessibility(settings.accessibility)
    settings.cost = normalizeCost(settings.cost)
    settings.prompts = normalizePrompts(settings.prompts)
    settings = { ...settings, ...normalizePreferences(settings) }
    writeStored(SETTINGS_KEY, settings)
    return clone(settings)
  },

  async projectsList() {
    await tick()
    return demoHas('no-project') ? [] : clone(projects)
  },
  async projectAdd(path) {
    await tick(200, 400)
    if (path) {
      const existing = projects.find((p) => p.path === path)
      if (existing) return clone(existing)
    }
    const name = path
      ? basename(path)
      : EXTRA_PROJECTS.find((n) => !projects.some((p) => p.name === n)) || `projekt-${projects.length + 1}`
    const project: Project = {
      id: uid('demo-'),
      name,
      path: path || `${HOME}/Projekty/${name}`,
      color: COLORS[projects.length % COLORS.length],
      addedAt: iso(),
      config: {}
    }
    project.config = detectConfig(project)
    projects = [...projects, project]
    return clone(project)
  },
  async projectUpdate(id, patch) {
    await tick()
    const project = getProject(id)
    const next: Project = { ...project, ...patch, config: { ...project.config, ...patch.config } }
    projects = projects.map((p) => (p.id === id ? next : p))
    return clone(next)
  },
  async projectRepos(projectId) {
    const project = getProject(projectId)
    const list = allRepos(project.path, project.config.repos, project.name)
    const chosen = findRepo(list, mockSelectedRepo.get(projectId))
    return { repos: list, selected: chosen.path, cwd: project.path }
  },
  async projectSelectRepo(projectId, key) {
    mockSelectedRepo.set(projectId, key)
    return mockApi.projectRepos(projectId)
  },
  async projectRemove(id) {
    await tick()
    projects = projects.filter((p) => p.id !== id)
  },
  async projectDetectConfig(id) {
    await tick(300, 600)
    return detectConfig(getProject(id))
  },
  async openInEditor() {
    await tick()
  },
  async openExternal(url) {
    if (!/^https?:\/\//.test(url)) throw new Error('Tylko adresy http(s).')
    window.open(url, '_blank', 'noopener,noreferrer')
  },
  async fileSaveAs() {
    await tick()
    return null
  },
  async revealPath() {
    await tick()
  },

  async termMessage(id, message, action) {
    const sim = sims.get(id)
    if (!sim) return false
    const { messages = [] } = sim.info
    if (action === 'drop') sim.info.messages = messages.filter((one) => one.id !== message)
    else {
      if (sim.info.status !== 'idle' && sim.info.status !== 'done') return false
      if (!messages.some((one) => one.id === message && one.state === 'waiting')) return false
      sim.info.messages = messages.map((one) =>
        one.id === message ? Object.assign({}, one, { state: 'handed' as const }) : one
      )
    }
    emitLocal('term:status', clone(sim.info))
    if (action === 'now') submit(sim, `Przeczytaj .skribly/tasks/${sim.info.taskKey ?? 'WEB-142'}/MESSAGES.md`)
    return true
  },
  async trackerSessionReportingGet(projectId) {
    return mockTrackerReporting.has(projectId)
  },
  async trackerMessagesGet(projectId) {
    return mockTrackerMessages.has(projectId)
  },
  async trackerMessagesSet(projectId, enabled) {
    if (enabled && mockTrackerReporting.has(projectId)) mockTrackerMessages.add(projectId)
    else mockTrackerMessages.delete(projectId)
    return mockTrackerMessages.has(projectId)
  },
  async trackerWorkRecordGet(projectId) {
    return mockWorkRecords.get(projectId) ?? 'off'
  },
  async trackerWorkRecordSet(projectId, mode) {
    mockWorkRecords.set(projectId, mode)
    return mode
  },
  async trackerSessionReportingSet(projectId, enabled) {
    if (enabled) mockTrackerReporting.add(projectId)
    else {
      mockTrackerReporting.delete(projectId)
      mockTrackerMessages.delete(projectId)
    }
    return enabled
  },
  async agentsDetect(force) {
    await tick(force ? 600 : 80, force ? 1000 : 200)
    return clone(AGENTS)
  },
  async agentCliUpdates() {
    return {}
  },

  async termCreate(opts) {
    await tick()
    if (opts.kind !== 'shell' && agentInfo(opts.kind)?.installed === false) {
      throw new Error(`${agentName(opts.kind)} nie jest zainstalowany. Instalacja: ${agentInfo(opts.kind)?.install}`)
    }
    const sim = createSim(opts)
    void boot(sim, opts.prompt, opts.resume)
    return clone(sim.info)
  },
  async termList() {
    await tick(30, 80)
    return [...sims.values()].map((s) => clone(s.info))
  },
  async acpRegistry() {
    return [
      {
        id: 'gemini',
        name: 'Gemini CLI',
        version: '0.73.0',
        description: 'Google official CLI for Gemini',
        installCommandText: 'npx -- @google/gemini-cli@0.73.0 --acp',
        startable: true
      }
    ]
  },
  async acpStart(opts) {
    const t = await mockApi.termCreate({ kind: 'shell', cwd: opts.cwd, projectId: opts.projectId })
    t.title = 'Gemini CLI (ACP)'
    t.acp = { agentId: opts.agentId, name: 'Gemini CLI' }
    mockAcp.set(t.id, { id: t.id, lines: opts.prompt ? [{ id: 1, kind: 'user', text: opts.prompt }] : [], plan: [] })
    return clone(t)
  },
  async acpTranscript(id) {
    return clone(mockAcp.get(id) ?? { id, lines: [], plan: [] })
  },
  async acpPrompt(id, text) {
    const tr = mockAcp.get(id)
    if (tr && text.trim()) tr.lines.push({ id: tr.lines.length + 1, kind: 'user', text: text.trim() })
  },
  async termWrite(id, data) {
    typeInto(getSim(id), data)
  },
  async termResize() {},
  async termKill(id) {
    const sim = sims.get(id)
    if (sim) kill(sim)
  },
  async termBuffer(id) {
    const data = sims.get(id)?.buffer
    return data ? [{ cols: 120, rows: 32, data }] : []
  },
  async chatsGet() {
    return []
  },
  async chatsSet() {},
  async chatExport() {
    await tick()
    return null
  },
  async chatStashList() {
    return []
  },
  async chatStashSave(input) {
    return {
      id: 'stash-demo',
      text: input.text,
      files: input.files || [],
      savedAt: '2026-11-28T10:00:00.000Z',
      chatId: input.chatId
    }
  },
  async chatStashRemove() {
    return []
  },
  async agentToolbox(agent) {
    return {
      agent,
      models: [
        { id: 'fable', label: 'Fable', hint: 'najnowszy, najmocniejszy' },
        { id: 'opus', label: 'Opus', hint: 'trudne zadania' },
        { id: 'sonnet', label: 'Sonnet', hint: 'codzienna praca' },
        { id: 'haiku', label: 'Haiku', hint: 'szybkie i tanie' }
      ],
      canPickModel: true,
      modelCommand: 'argument',
      efforts: agent === 'claude' ? ['low', 'medium', 'high', 'xhigh', 'max'] : [],
      commands: [
        { name: 'model', description: 'Zmień model', source: 'builtin' },
        { name: 'compact', description: 'Skróć kontekst rozmowy', source: 'builtin' },
        { name: 'clear', description: 'Zacznij rozmowę od nowa', source: 'builtin' },
        { name: 'review', description: 'Przegląd kodu', source: 'project' },
        { name: 'frontend-design:frontend-design', description: 'Projektowanie interfejsu', source: 'plugin' }
      ],
      remoteControl: agent === 'claude',
      plugins: agent === 'claude'
    }
  },
  async termStats() {
    return {
      subagents: 2,
      subagentsRunning: 1,
      subagentList: [
        {
          id: 'demo-sub-1',
          title: 'Check the tests of the payments module',
          kind: 'Explore',
          state: 'done' as const,
          startedAt: Date.now() - 300_000,
          endedAt: Date.now() - 212_000
        },
        {
          id: 'demo-sub-2',
          title: 'Find the callers of the old API',
          kind: 'general-purpose',
          state: 'working' as const,
          startedAt: Date.now() - 95_000
        }
      ],
      model: 'claude-opus-5-5',
      contextTokens: 48200,
      usage: [
        {
          agent: 'claude' as const,
          model: 'claude-opus-5-5',
          input: 412,
          output: 38_400,
          cacheWrite: 61_200,
          cacheRead: 1_840_000,
          write1h: 52_000
        }
      ]
    }
  },
  async termSend(id, text) {
    const sim = sims.get(id)
    if (sim) broadcastTo(sim, text)
  },
  async termLimitResume(id, on) {
    const sim = sims.get(id)
    if (!sim?.info.limit) return
    sim.info.limit = { ...sim.info.limit, armed: on || undefined }
    emitLocal('term:status', clone(sim.info))
  },
  async pickFiles() {
    return []
  },
  async expandAttachments(paths) {
    return { files: paths }
  },
  async attachmentSave(name) {
    return `/tmp/${name}`
  },
  async windowCaptureList() {
    return {
      status: 'ok' as const,
      windows: [
        { id: 'window:1:0', name: 'Ustawienia – Przeglądarka', thumbnail: demoWindow('Ustawienia', '#3b5bdb') },
        { id: 'window:2:0', name: 'Terminal', thumbnail: demoWindow('Terminal', '#2b2d42') },
        { id: 'window:3:0', name: 'Dokumentacja', thumbnail: demoWindow('Dokumentacja', '#2f9e44') }
      ]
    }
  },
  async windowCaptureSave(id) {
    const base = `/tmp/${id.replace(/[^\w]+/g, '-')}-okno`
    return { files: [`${base}.png`, `${base}.txt`], text: 'ok' as const }
  },
  async imageDataUrl() {
    return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  },
  async attachmentPreview() {
    await tick()
    return { kind: 'missing' as const }
  },
  async attachmentTokens(paths) {
    await tick()
    return { tokens: paths.length * 12_000, uncounted: 0 }
  },
  async attachmentPdfOpen() {
    await tick()
  },
  async vcsCloneUrl() {
    throw new Error('Klonowanie nie działa w trybie pokazowym.')
  },
  async vcsCloneCancel() {},
  async cloneFolder() {
    return undefined
  },
  async termPreviews() {
    return [...sims.entries()].map(([id, sim]) => ({
      id,
      lines: (sim.buffer || '')
        .replace(ANSI, '')
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .slice(-14)
    }))
  },
  async termBroadcast(ids, text) {
    for (const id of ids) {
      const sim = sims.get(id)
      if (sim) broadcastTo(sim, text)
    }
  },
  async attentionList() {
    return hideSnoozed(snapshotOf(marks), parks, Date.now())
  },
  async sessionWarnings() {
    return demoWarnings()
  },
  async sessionWarningDismiss(id, kind) {
    demoAway.add(`${kind}:${id}`)
    emitLocal('session:warnings', demoWarnings())
  },
  async termInterrupt(id) {
    const sim = sims.get(id)
    if (sim?.info.status !== 'working') return false
    demoAway.add(`retry:${id}`)
    emitLocal('session:warnings', demoWarnings())
    setStatus(sim, 'idle')
    return true
  },
  async sessionWindows() {
    return sessionWindowIds
  },
  async sessionWindow(id, open) {
    const others = sessionWindowIds.filter((x) => x !== id)
    sessionWindowIds = open ? [...others, id] : others
    emitLocal('session:windows', sessionWindowIds)
  },
  async sessionParks() {
    return parks
  },
  async sessionPark(id, patch) {
    parks = patchPark(parks, id, patch)
    return parks
  },
  async sessionOrder(ids) {
    parks = orderParks(parks, ids)
    return parks
  },
  async sessionActivity(ids) {
    const start = Date.now() - (demoHas('left') ? 4 * DAY : 0)
    return Object.fromEntries(ids.map((id) => [id, usedAt.get(id) ?? start]))
  },
  async sessionUsed(id) {
    markUsed(id)
  },
  async archiveList() {
    return archivedSims
  },
  async archiveAdd(id) {
    const sim = sims.get(id)
    if (!sim) throw new Error('Terminal został zamknięty.')
    const { kind, cwd, title, agent, agentSession = 'demo', projectId, taskKey, name, worktree } = sim.info
    const record = { id, kind: agent || kind, cwd, title, agent, agentSession, projectId, taskKey, name, worktree }
    archivedSims = [...archivedSims, { ...archiveMark(Date.now(), parks[id]), ...record }]
    kill(sim)
    return archivedSims
  },
  async archiveRestore(id) {
    const record = archivedSims.find((r) => r.id === id)
    if (!record) throw new Error('Tej sesji nie ma już w archiwum.')
    const restored = await mockApi.termCreate({ ...record, resume: record.agentSession })
    archivedSims = archivedSims.filter((r) => r.id !== id)
    return restored
  },
  async archiveRemove(id) {
    archivedSims = archivedSims.filter((r) => r.id !== id)
    return archivedSims
  },
  async sessionSettleActions() {
    return { ran: false as const }
  },
  async termVisible() {},
  async termApproval(id) {
    const sim = sims.get(id)
    if (!sim || sim.info.status !== 'blocked') return undefined
    return parseApproval(screenLines(sim.buffer).slice(-40), sim.info.agent)
  },
  async termApprove(id, fingerprint, kind) {
    await tick()
    const sim = sims.get(id)
    if (!sim || sim.info.status === 'exited') return { ok: false, reason: 'unavailable' }
    const now =
      sim.info.status === 'blocked' ? parseApproval(screenLines(sim.buffer).slice(-40), sim.info.agent) : undefined
    const decision = guardAnswer(now, fingerprint, kind)
    if (!decision.ok) return decision
    typeInto(sim, decision.keys)
    return { ok: true }
  },
  async termSeen(id) {
    const sim = sims.get(id)
    if (!sim) return
    const seen = seenMark(marks[id])
    if (seen !== marks[id]) setMark(id, seen)
    if (sim.info.status === 'done') setStatus(sim, 'idle')
    else if (!sim.info.seen) {
      sim.info.seen = true
      emitLocal('term:status', clone(sim.info))
    }
  },
  async termUnseen(id) {
    const sim = sims.get(id)
    if (!sim || sim.info.kind === 'shell' || sim.info.status === 'working' || sim.info.status === 'starting') return
    sim.info.seen = false
    setMark(id, unseenMark(marks[id], Date.now(), meaningLine(screenLines(sim.buffer).slice(-30))))
    emitLocal('term:status', clone(sim.info))
  },
  async termExplain(id) {
    await tick()
    return explain(getSim(id))
  },
  async chatShell(_chatId, _cwd, command) {
    return { output: `demo: ${command}`, exitCode: 0 }
  },
  async chatShellStop() {
    await tick()
  },
  async termRead(id, lines = 40) {
    return screenLines(getSim(id).buffer).slice(-lines).join('\n')
  },
  async termRename(id, title) {
    const sim = getSim(id)
    sim.info.title = title.trim() || sim.info.title
    emitLocal('term:status', clone(sim.info))
    return clone(sim.info)
  },
  async layoutGet() {
    return clone(layout)
  },
  async layoutSet(next) {
    layout = next
    writeStored(LAYOUT_KEY, next)
  },

  async worktreeList(projectId) {
    await tick()
    return clone(worktreesOf(getProject(projectId)))
  },
  async worktreeCreate({ projectId, branch, base }) {
    await tick(400, 800)
    return clone(createWorktree(getProject(projectId), branch.trim(), base))
  },
  async worktreeRemove({ projectId, path, force }) {
    await tick(300, 500)
    const project = getProject(projectId)
    const list = worktreesOf(project)
    const tree = list.find((w) => w.path === path)
    if (!tree) throw new Error('Nie ma takiego worktree.')
    if (tree.main) throw new Error('Nie można usunąć głównego katalogu projektu.')
    if (tree.locked && !force)
      throw new Error(`Worktree ${tree.branch} jest zablokowany (sesja agenta). Usuń z wymuszeniem, jeśli na pewno.`)
    if (tree.branch.includes('WEB-150') && !force)
      throw new Error('Worktree ma niezacommitowane zmiany. Usuń z wymuszeniem, jeśli na pewno.')
    worktrees.set(
      project.id,
      list.filter((w) => w !== tree)
    )
  },

  async controlInfo() {
    await tick()
    const info: ControlInfo = {
      running: settings.controlApi,
      port: settings.controlApi ? 47615 : undefined,
      file: '~/.skribly/control.json',
      cliInstalled: true,
      cliPath: `${HOME}/.local/bin/skribly`
    }
    return info
  },
  async remoteViewInfo() {
    await tick()
    return remoteView
  },
  async remoteViewStart() {
    await tick()
    remoteView = {
      running: true,
      control: false,
      port: 48210,
      urls: ['http://192.168.1.20:48210/8f3a1c9e2b7d4a60c5e8f1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6']
    }
    return remoteView
  },
  async remoteViewStop() {
    await tick()
    remoteView = { running: false, control: false, urls: [] }
    return remoteView
  },
  async remoteViewControl(on) {
    await tick()
    remoteView = { ...remoteView, control: remoteView.running && on }
    return remoteView
  },
  async remoteSendDone() {
    await tick()
  },
  async guestShareInfo() {
    await tick()
    return guestShares
  },
  async guestShareStart(chatId: string) {
    await tick()
    remoteView = {
      running: true,
      port: 48210,
      urls: ['http://192.168.1.20:48210/8f3a1c9e2b7d4a60c5e8f1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6']
    }
    if (!guestShares.shares.some((g) => g.chatId === chatId))
      guestShares = {
        ...guestShares,
        shares: [
          ...guestShares.shares,
          {
            id: `g${guestShares.shares.length + 1}`,
            chatId,
            urls: ['http://192.168.1.20:48210/guest/1c9e2b7d4a60c5e8f1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e68f3a']
          }
        ]
      }
    return guestShares
  },
  async guestShareStop(shareId: string) {
    await tick()
    guestShares = {
      shares: guestShares.shares.filter((g) => g.id !== shareId),
      proposals: guestShares.proposals.filter((p) => p.shareId !== shareId)
    }
    return guestShares
  },
  async guestProposalResolve(proposalId: string) {
    await tick()
    guestShares = { ...guestShares, proposals: guestShares.proposals.filter((p) => p.id !== proposalId) }
    return guestShares
  },
  async controlInstallCli() {
    await tick(400, 700)
    return `Polecenie skribly zainstalowane w ${HOME}/.local/bin/skribly. Sprawdź w terminalu: skribly list`
  },
  async skillInstallSkribly(projectId) {
    await tick(500, 900)
    getProject(projectId)
    return [
      'claude/skribly → .claude/skills/skribly/SKILL.md',
      'codex/skribly → .agents/skills/skribly/SKILL.md',
      'cursor/skribly → .cursor/rules/skribly.mdc',
      'gemini/skribly → .gemini/commands/skribly.toml'
    ]
  },

  async chatSend(opts) {
    const token = (chatTokens.get(opts.chatId) ?? 0) + 1
    chatTokens.set(opts.chatId, token)
    const alive = () => chatTokens.get(opts.chatId) === token
    const emit = (event: ChatEvent) => alive() && emitLocal('chat:event', { chatId: opts.chatId, event })
    demoChats.add(opts.chatId)
    markDemoDay(opts.chatId, undefined)
    const reply = chatReply(opts.text, opts.agent, opts.cwd)
    await delay(600)
    if (opts.agent === 'claude') emit({ t: 'init', model: opts.model || 'claude-opus-5' })
    const stream = async (parts: string[], base: number, spread: number): Promise<boolean> => {
      if (!parts.length) return true
      if (!alive()) return false
      emit({ t: 'text', text: parts[0] })
      await delay(base + Math.random() * spread)
      return stream(parts.slice(1), base, spread)
    }
    if (!(await stream(chunks(reply.lead), 60, 90))) return
    await delay(300)
    emit({ t: 'tool', name: reply.tool.name, detail: reply.tool.detail })
    await delay(900)
    if (!(await stream(chunks(reply.body), 50, 80))) return
    emit({
      t: 'done',
      sessionId: opts.sessionId || sessionId(),
      cost: opts.agent === 'claude' ? Number((0.012 + Math.random() * 0.03).toFixed(4)) : undefined,
      ...(opts.agent === 'claude' ? { tokens: 38_400, contextWindow: 200_000 } : {})
    })
    demoChats.delete(opts.chatId)
    markDemoDay(opts.chatId, 'turn')
  },
  async chatSecrets() {
    return demoSecrets
  },
  async chatSecretSave(name) {
    demoSecrets = [...new Set([...demoSecrets, name])].toSorted()
    return demoSecrets
  },
  async chatSecretRemove(name) {
    demoSecrets = demoSecrets.filter((item) => item !== name)
    return demoSecrets
  },
  async scratchClean() {
    await tick()
    return 0
  },
  async foldersMissing() {
    return []
  },
  async termRepairFolder(id) {
    const sim = sims.get(id)
    if (!sim) throw new Error('Terminal został zamknięty.')
    sim.info.cwdMissing = undefined
    return { ...sim.info }
  },
  async scratchDir() {
    await tick()
    return `/demo/scratch/${Date.now().toString(36)}`
  },
  async chatTitle() {
    return null
  },
  async chatStop(chatId) {
    chatTokens.set(chatId, (chatTokens.get(chatId) ?? 0) + 1)
    demoChats.delete(chatId)
    markDemoDay(chatId, undefined)
  },
  async secondReview() {
    await tick()
    return {
      files: 3,
      cut: false,
      base: 'main',
      remarks: [
        {
          title: 'The list is empty after midnight',
          file: 'src/stops.ts',
          line: 42,
          fails: 'With a departure at 00:05 the filter compares it with the day before, so no row is shown.'
        }
      ]
    }
  },
  async secondReviewStop() {},
  async chatNextPrompt() {
    await tick()
    return 'Demo: add a test for this change and run it.'
  },
  async chatSteerState(_chatId) {
    return { busy: false, injectable: false }
  },
  async chatSteer(_chatId, _text) {
    return { ok: false, reason: 'queued-unsupported' as const }
  },

  async trackersList() {
    await tick()
    return clone(trackers)
  },
  async trackerSave(input) {
    await tick(200, 400)
    const existing = trackers.find((t) => t.id === input.id)
    const account: TrackerAccount = {
      id: existing?.id || uid('trk-'),
      kind: input.kind,
      name: input.name,
      url: input.url.replace(/\/+$/, ''),
      user: input.user,
      scope: input.scope,
      hasSecret: Boolean(input.secret) || Boolean(existing?.hasSecret)
    }
    trackers = existing ? trackers.map((t) => (t.id === account.id ? account : t)) : [...trackers, account]
    return clone(account)
  },
  async trackerRemove(id) {
    await tick()
    trackers = trackers.filter((t) => t.id !== id)
  },
  async trackerTest(id) {
    await tick(600, 1100)
    const account = trackers.find((t) => t.id === id)
    if (!account) return { ok: false, message: 'Nie ma takiego konta.' }
    if (!account.hasSecret) return { ok: false, message: 'Brak tokenu API — uzupełnij go w ustawieniach konta.' }
    return { ok: true, message: `Połączono jako ${USER.name} (${account.url}).` }
  },
  async tasksMine(trackerId) {
    await tick(250, 500)
    const ids = new Set(trackers.map((t) => t.id))
    return clone(TASKS.filter((t) => ids.has(t.trackerId) && (!trackerId || t.trackerId === trackerId)))
  },
  async taskGet(trackerId, key) {
    await tick(200, 400)
    const task = TASKS.find((t) => t.key === key && t.trackerId === trackerId) || TASKS.find((t) => t.key === key)
    if (!task) throw new Error(`Nie znaleziono zadania ${key}.`)
    return clone({ ...task, ...(TASK_DETAILS[key] || { description: '_(brak opisu)_', comments: [] }) })
  },
  async trackerCapabilities(trackerId) {
    await tick(40, 90)
    const kind = trackers.find((t) => t.id === trackerId)?.kind || 'jira'
    const all = { comment: true, statuses: true, assign: true, create: true, search: true }
    if (kind === 'redmine')
      return { ...all, logTime: true, activities: true, types: true, priority: true, labels: false, attach: false }
    if (kind === 'jira')
      return { ...all, logTime: true, activities: false, types: true, priority: true, labels: true, attach: true }
    if (kind === 'gitlab')
      return { ...all, logTime: true, activities: false, types: true, priority: false, labels: true, attach: true }
    if (kind === 'linear')
      return { ...all, logTime: false, activities: false, types: false, priority: true, labels: true, attach: false }
    return { ...all, logTime: false, activities: false, types: false, priority: false, labels: true, attach: false }
  },
  async trackerProjects(trackerId) {
    await tick(150, 300)
    return trackerId === 'trk-redmine'
      ? [
          { id: '3', key: castProject('mobile-app').slug, name: projectName('mobile-app'), suggested: true },
          { id: '4', key: castProject('team-handbook').slug, name: projectName('team-handbook') }
        ]
      : [
          { id: 'WEB', key: 'WEB', name: `${projectName('website-refresh')} (WEB)`, suggested: true },
          { id: 'DOC', key: 'DOC', name: `${projectName('team-handbook')} (DOC)` }
        ]
  },
  async trackerCreateMeta(trackerId) {
    await tick(100, 200)
    return trackerId === 'trk-redmine'
      ? {
          types: [
            { id: '1', name: 'Błąd' },
            { id: '2', name: 'Funkcjonalność' },
            { id: '3', name: 'Wsparcie' }
          ],
          priorities: [
            { id: '1', name: 'Niski' },
            { id: '2', name: 'Normalny', current: true },
            { id: '3', name: 'Wysoki' }
          ],
          labels: []
        }
      : {
          types: [
            { id: '10001', name: 'Zadanie' },
            { id: '10002', name: 'Błąd' },
            { id: '10003', name: 'Historyjka' }
          ],
          priorities: [
            { id: '1', name: 'Highest' },
            { id: '2', name: 'High' },
            { id: '3', name: 'Medium' },
            { id: '4', name: 'Low' }
          ],
          labels: CAST_LABELS.map((l) => ({ id: l.key, name: castText(l.name, demoPolish) }))
        }
  },
  async trackerActivities(trackerId) {
    await tick(60, 120)
    return trackerId === 'trk-redmine'
      ? [
          { id: '8', name: 'Programowanie', current: true },
          { id: '9', name: 'Analiza' },
          { id: '10', name: 'Testy' }
        ]
      : []
  },
  async taskComment(_trackerId, key, markdown) {
    await tick(200, 400)
    const detail = TASK_DETAILS[key] || (TASK_DETAILS[key] = { description: '_(brak opisu)_', comments: [] })
    detail.comments = [
      ...(detail.comments || []),
      { author: USER.name, date: new Date().toISOString(), body: markdown }
    ]
  },
  async taskE2eShots() {
    await tick(40, 90)
    return [
      { name: 'favorites-sync.png', size: 184_320 },
      { name: 'stop-code.png', size: 201_728 }
    ]
  },
  async taskCommentShots({ trackerId, key, markdown, shots }) {
    const links = shots.map((name) => `![${name}](/uploads/demo/${name})`)
    await this.taskComment(
      trackerId,
      key,
      links.length
        ? `${markdown.trimEnd()}\n\n**Zrzuty ekranu**\n\n${links.map((l) => `- ${l}`).join('\n')}\n`
        : markdown
    )
    return { attached: links.length }
  },
  async taskStatuses(trackerId, key) {
    await tick(120, 240)
    const currentStatus = TASKS.find((t) => t.key === key)?.status
    const names =
      trackerId === 'trk-redmine'
        ? ['Nowy', 'W realizacji', 'Informacja zwrotna', 'Rozwiązany', 'Zamknięty']
        : ['Do zrobienia', 'W toku', 'Code review', 'Do weryfikacji', 'Gotowe']
    return names.map((name) => ({ id: name, name, current: name === currentStatus }))
  },
  async taskSetStatus(_trackerId, key, statusId) {
    await tick(200, 400)
    const task = TASKS.find((t) => t.key === key)
    if (task) Object.assign(task, { status: statusId, updated: new Date().toISOString() })
  },
  async taskAssign(_trackerId, key, to) {
    await tick(200, 400)
    const task = TASKS.find((t) => t.key === key)
    if (task) task.assignee = to === null ? undefined : USER.name
  },
  async taskCreate(input) {
    await tick(300, 600)
    const account = trackers.find((t) => t.id === input.trackerId)
    const redmine = account?.kind === 'redmine'
    const key = redmine ? String(2052 + TASKS.length) : `${input.project}-${152 + TASKS.length}`
    const task: Task = {
      key,
      trackerId: input.trackerId,
      trackerKind: account?.kind || 'jira',
      title: input.title,
      status: redmine ? 'Nowy' : 'Do zrobienia',
      url: redmine ? `${REDMINE}/issues/${key}` : `${JIRA}/browse/${key}`,
      updated: new Date().toISOString(),
      assignee: USER.name,
      labels: input.labels || [],
      project: projectName(redmine ? 'mobile-app' : 'website-refresh')
    }
    TASKS.unshift(task)
    TASK_DETAILS[key] = { description: input.description || '', comments: [] }
    return clone({ ...task, ...TASK_DETAILS[key] })
  },
  async taskLogTime(_trackerId, _key, entry) {
    await tick(200, 400)
    if (!(entry.hours > 0)) throw new Error('Podaj liczbę godzin większą od zera (najwyżej 24).')
  },
  async taskSearch(query, opts) {
    await tick(250, 450)
    const q = query.trim().toLowerCase()
    return clone(
      TASKS.filter(
        (t) =>
          (!opts?.trackerId || t.trackerId === opts.trackerId) &&
          `${t.key} ${t.title} ${t.labels.join(' ')}`.toLowerCase().includes(q)
      )
    )
  },
  async taskLocalState(key) {
    await tick(60, 120)
    return key === 'WEB-142'
      ? `# Stan: WEB-142\n\nEtap: implementacja\nNastępny krok: testy zapisu ulubionych\n\n## Zrobione\n- kody przystanków w API i w szufladzie\n- zapis ulubionych zalogowanego użytkownika\n\n## Otwarte pytania\n- czy kolejność przystanków też synchronizujemy?\n`
      : null
  },
  async taskNotes(key, projectId) {
    await tick(40, 90)
    return mockNotes[`${projectId}:${key}`] ?? (key === 'WEB-142' ? DEMO_NOTES : '')
  },
  async taskNotesSave({ projectId, key, notes }) {
    await tick(60, 140)
    mockNotes[`${projectId}:${key}`] = notes
  },
  async taskFiles(key) {
    await tick(40, 90)
    return clone(mockTaskFiles[key] ?? [])
  },
  async taskFilesAdd({ key }) {
    await tick(120, 240)
    const name = `dodany-plik-${(mockTaskFiles[key] ?? []).length + 1}.txt`
    mockTaskFiles[key] = [
      ...(mockTaskFiles[key] ?? []),
      { name, rel: `attachments/user/${name}`, path: `/demo/${name}`, size: 2_048, source: 'user', image: false }
    ]
    return { files: clone(mockTaskFiles[key]), rejected: [] }
  },
  async taskFileRemove({ key, rel }) {
    await tick(40, 90)
    mockTaskFiles[key] = (mockTaskFiles[key] ?? []).filter((f) => f.rel !== rel)
    return clone(mockTaskFiles[key])
  },
  async taskStart({ projectId, task, agent, createBranch, worktree }) {
    await tick(300, 600)
    const project = getProject(projectId)
    const dir = `${project.path}/.skribly/tasks/${safeKey(task.key)}`
    let branch: string | undefined
    if (createBranch || worktree) {
      branch = (project.config.branchTemplate || 'feature/{key}-{slug}')
        .replace('{key}', safeKey(task.key))
        .replace('{slug}', slug(task.title))
        .replace(/-+$/, '')
      const r = repoOf(project.id)
      if (worktree) createWorktree(project, branch)
      else if (!r.status.files.some((f) => f.kind !== 'untracked')) {
        if (!r.local.includes(branch)) r.local.push(branch)
        r.status = { ...r.status, branch, upstream: undefined, ahead: 0, behind: 0 }
      } else branch = undefined
    }
    const skill = installedSkills.get(project.id)?.get('task')
    const prompt =
      skill && (agent === 'claude' || agent === 'codex') && skill.has(agent)
        ? `${agent === 'codex' ? '$' : '/'}task ${task.key}`
        : `Pracujemy nad zadaniem ${task.key}. Treść i komentarze są w .skribly/tasks/${safeKey(task.key)}/TASK.md, stan pracy w STATE.md. Najpierw przeczytaj oba pliki i zaproponuj krótki plan. Zanim zaczniesz zmieniać kod, poczekaj na moje „ok”.`
    const sim = createSim({
      kind: agent,
      cwd: project.path,
      projectId: project.id,
      taskKey: task.key,
      title: `${task.key} · ${agent}`,
      worktree: worktree ? branch : undefined
    })
    void boot(sim, prompt)
    if (!localTaskList.some((t) => t.key === task.key && t.projectId === project.id)) {
      localTaskList = [
        {
          key: task.key,
          projectId: project.id,
          title: task.title,
          branch,
          stage: 'analiza',
          dir,
          updated: iso(),
          next: 'przeczytać TASK.md i zaproponować plan'
        },
        ...localTaskList
      ]
    }
    return { terminal: clone(sim.info), dir, branch }
  },
  async localTasks(projectId, archived = false) {
    await tick()
    return clone(
      localTaskList.filter((t) => (!projectId || t.projectId === projectId) && Boolean(t.archived) === archived)
    )
  },
  async localTaskText({ key, title, description }) {
    await tick()
    const found = localTaskList.find((t) => t.key === key)
    if (!found) throw new Error('Tekst można zmienić tylko we własnym zadaniu, które ma już folder.')
    const saved = demoDescriptions.get(key) ?? ''
    if (title === undefined && description === undefined) return { title: found.title, description: saved }
    const next = { title: (title ?? found.title).trim(), description: (description ?? saved).trim() }
    if (!next.title) throw new Error('Tytuł zadania nie może być pusty.')
    localTaskList = localTaskList.map((t) => (t.key === key ? { ...t, title: next.title } : t))
    demoDescriptions.set(key, next.description)
    return next
  },
  async taskLabels() {
    await tick()
    return clone(demoLabels)
  },
  async taskLabelsSet(trackerId, key, labels) {
    await tick()
    const clean = cleanLabels(labels)
    if (clean.length) demoLabels[labelKey(trackerId, key)] = clean
    else delete demoLabels[labelKey(trackerId, key)]
    return clone(demoLabels)
  },
  async taskSyncMerged() {
    await tick()
    return []
  },
  async taskLifecycle({ projectId, key, action }) {
    await tick()
    if (action === 'purge') {
      localTaskList = localTaskList.filter((t) => !(t.key === key && t.projectId === projectId))
      return
    }
    localTaskList = localTaskList.map((t) =>
      t.key !== key || t.projectId !== projectId
        ? t
        : action === 'archive'
          ? { ...t, archived: true }
          : action === 'restore'
            ? { ...t, archived: false }
            : { ...t, stage: 'analiza', next: 'przeczytać TASK.md i zaproponować plan' }
    )
  },
  async taskStageInfo(key) {
    await tick(40, 90)
    const local = localTaskList.find((t) => t.key === key)
    return clone({
      started: Boolean(local) || key === 'WEB-142',
      spec: key === 'WEB-142',
      ...(DEMO_SIZES[key] ? { size: DEMO_SIZES[key] } : {}),
      ...(local?.branch ? { branch: local.branch } : {})
    })
  },
  async taskStage({ projectId, task, agent, stage, model, effort }) {
    await tick(200, 400)
    const project = getProject(projectId)
    const dir = `${project.path}/.skribly/tasks/${safeKey(task.key)}`
    const def = stageDef(stage)
    const sim = createSim({
      kind: agent,
      cwd: project.path,
      projectId: project.id,
      taskKey: task.key,
      title: `${task.key} · ${def.label}`,
      model,
      effort
    })
    void boot(
      sim,
      stagePrompt(stage, {
        key: safeKey(task.key),
        rel: `.skribly/tasks/${safeKey(task.key)}`,
        baseBranch: project.config.baseBranch,
        commitTemplate: project.config.commitTemplate
      })
    )
    return { terminal: clone(sim.info), dir }
  },

  async gitStatus(projectId) {
    await tick()
    return clone(repoOf(projectId).status)
  },
  async opencodeProvider(action, input) {
    await tick()
    const configFile = `${HOME}/.config/opencode/opencode.json`
    if (action === 'remove') opencodeDemo = opencodeDemo.filter((p) => p.id !== input?.id)
    const clean =
      action === 'list' || action === 'remove' ? undefined : validateProvider(input as OpencodeProviderInput)
    if (clean && action === 'apply')
      opencodeDemo = [...opencodeDemo.filter((p) => p.id !== clean.id), { ...clean, owned: true }]
    return {
      file: configFile,
      exists: true,
      providers: clone(opencodeDemo),
      ...(clean && action === 'preview'
        ? {
            preview: {
              replaces: opencodeDemo.some((p) => p.id === clean.id),
              entry: JSON.stringify({ provider: { [clean.id]: providerEntry(clean) } }, null, 2)
            }
          }
        : {})
    }
  },
  async termChanges(id) {
    await tick()
    const info = getSim(id).info
    const repo = info.projectId ? repoOf(info.projectId) : undefined
    return paneChanges(
      repo?.status.branch || '',
      repo?.status.files || [],
      (repo?.status.files || []).map((f, i) => `${12 - i}\t${i}\t${f.path}`).join('\n')
    )
  },
  async folderChanges(cwd) {
    await tick()
    const repo = repoOf((projects.find((p) => p.path === cwd) ?? projects[0]).id)
    return paneChanges(repo.status.branch, repo.status.files, '')
  },
  async termDiff(id, changed) {
    const { projectId } = getSim(id).info
    if (!projectId) throw new Error('Tego pliku nie ma już wśród zmian.')
    return mockApi.gitDiff(projectId, changed, false)
  },
  async gitDiff(projectId, path, staged) {
    await tick()
    const project = getProject(projectId)
    const files = repoOf(projectId).status.files
    const entry = files.find((f) => f.path === path && f.staged === staged) || files.find((f) => f.path === path)
    const language = languageOf(path)
    if (entry?.kind === 'added' || entry?.kind === 'untracked')
      return { original: '', modified: contentOf(project, path), language }
    if (entry?.kind === 'deleted') return { original: contentOf(project, path), modified: '', language, deleted: true }
    return { original: originalOf(project, path), modified: contentOf(project, path), language }
  },
  async reviewTurns() {
    await tick()
    return clone(mockTurns())
  },
  async reviewLoad(projectId, scope, range) {
    await tick()
    const project = getProject(projectId)
    const status = repoOf(projectId).status
    const seen = new Set<string>()
    const changes: MockChange[] = []
    for (const f of status.files) {
      if (seen.has(f.path)) continue
      seen.add(f.path)
      const modified = f.kind === 'deleted' ? '' : contentOf(project, f.path)
      const original = f.kind === 'added' || f.kind === 'untracked' ? '' : originalOf(project, f.path)
      changes.push({
        path: f.path,
        kind:
          f.kind === 'untracked' || f.kind === 'conflict' ? (f.kind === 'untracked' ? 'added' : 'modified') : f.kind,
        original,
        modified
      })
    }
    if (scope === 'range') return mockReviewData(projectId, scope, mockRangeChanges(changes, range))
    if (scope === 'turn') {
      const turn = changes.slice(0, 2)
      return { ...mockReviewData(projectId, scope, turn), turnAt: new Date(Date.now() - 4 * 60_000).toISOString() }
    }
    if (scope === 'merge-request') {
      for (const path of Object.keys(ORIGINAL[projectId] || {})
        .filter((p) => !seen.has(p))
        .slice(0, 3))
        changes.push({
          path,
          kind: 'modified',
          original: originalOf(project, path),
          modified: contentOf(project, path)
        })
    }
    changes.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    return mockReviewData(
      projectId,
      scope,
      changes,
      scope === 'merge-request' ? project.config.baseBranch || 'main' : undefined
    )
  },
  async reviewMark(projectId, scope, name, print) {
    await tick()
    mockReviewMark(projectId, scope, name, print)
  },
  async skillFindings(projectId) {
    await tick()
    const changed = repoOf(projectId).status.files.find((f) => f.kind !== 'deleted')
    if (!changed) return { reports: [], skipped: [] }
    const finding = {
      severity: 'medium' as const,
      file: changed.path,
      line: 1,
      message: 'No test covers this change',
      fix: 'add a test'
    }
    const report = {
      skill: 'review',
      createdAt: '2026-11-20T18:00:00.000Z',
      base: null,
      verdict: null,
      findings: [finding]
    }
    return { reports: [report], skipped: [] }
  },
  async diffNotesList(projectId) {
    await tick()
    return sortNotes(clone(diffNotesOf(projectId)))
  },
  async diffNoteSave(projectId, note) {
    await tick()
    const list = diffNotesOf(projectId)
    const saved = sanitizeNote(
      note,
      () => `n${Date.now()}${list.length}`,
      () => new Date().toISOString()
    )
    if (!saved) throw new Error('Notatka musi mieć plik, tekst i poprawny zakres linii.')
    const at = list.findIndex((n) => n.id === saved.id)
    if (at >= 0) list[at] = { ...saved, createdAt: list[at].createdAt }
    else list.push(saved)
    return clone(saved)
  },
  async diffNotesRemove(projectId, ids) {
    await tick()
    diffNotesStore.set(
      projectId,
      diffNotesOf(projectId).filter((n) => !ids.includes(n.id))
    )
  },
  async gitDiscard(projectId, paths) {
    await tick()
    const project = getProject(projectId)
    const r = repoOf(projectId)
    const chosen = new Set(paths)
    r.status.files = r.status.files.filter((f) => f.staged || !chosen.has(f.path))
    for (const p of paths) edits.delete(`${project.id}:${p}`)
  },
  async gitStage(projectId, paths, stage) {
    await tick()
    const r = repoOf(projectId)
    const chosen = new Set(paths)
    const keep: GitFile[] = []
    const moved: GitFile[] = []
    for (const f of r.status.files) {
      if (!chosen.has(f.path) || f.staged === stage) keep.push(f)
      else
        moved.push(
          file(
            f.path,
            stage ? (f.kind === 'untracked' ? 'added' : f.kind) : f.kind === 'added' ? 'untracked' : f.kind,
            stage
          )
        )
    }
    r.status.files = [...keep, ...moved.filter((m) => !keep.some((k) => k.path === m.path && k.staged === m.staged))]
  },
  async productionErrorRange() {
    return { commits: [] }
  },
  async productionErrorStart() {
    throw new Error('Niepoprawny raport błędu produkcyjnego.')
  },
  async productionErrorDraft() {
    throw new Error('Szkic poprawki można otworzyć tylko z gałęzi roboczej, nie z main ani develop.')
  },
  async gitLog(projectId, limit = 300) {
    await tick(80, 200)
    return clone(repoOf(projectId).log.slice(0, limit))
  },
  async gitCommitFiles(projectId, hash) {
    await tick()
    return { files: commitFilesOf(projectId, hash), more: 0 }
  },
  async gitCommitDiff(projectId, hash, path) {
    const project = getProject(projectId)
    await tick()
    const added = commitFilesOf(projectId, hash).some((f) => f.path === path && f.kind === 'added')
    return {
      original: added ? '' : originalOf(project, path),
      modified: contentOf(project, path),
      language: languageOf(path)
    }
  },
  async gitBranches(projectId) {
    await tick()
    const r = repoOf(projectId)
    return { current: r.status.branch, local: [...r.local], remote: [...r.remote] }
  },
  async gitCheckout(projectId, branch, create) {
    await tick(150, 300)
    const r = repoOf(projectId)
    const local = branch.replace(/^origin\//, '')
    if (create) {
      if (r.local.includes(local)) throw new Error(`fatal: gałąź „${local}” już istnieje`)
      r.local.push(local)
      r.log[0]?.refs.push(local)
    } else if (!r.local.includes(local)) {
      if (!r.remote.includes(`origin/${local}`)) throw new Error(`fatal: nie ma gałęzi „${branch}”`)
      r.local.push(local)
    }
    r.status = {
      ...r.status,
      branch: local,
      upstream: r.remote.includes(`origin/${local}`) ? `origin/${local}` : undefined,
      ahead: 0,
      behind: 0
    }
  },
  async gitCommit(projectId, message) {
    await tick(200, 400)
    const r = repoOf(projectId)
    const staged = r.status.files.filter((f) => f.staged)
    if (!staged.length) throw new Error('Brak zmian w poczekalni — zaznacz pliki do commita.')
    const subject = message.split('\n')[0].trim()
    if (!subject) throw new Error('Wiadomość commita jest pusta.')
    const branch = r.status.branch
    const head = r.log.find((c) => c.refs.includes(branch)) || r.log[0]
    if (head) head.refs = head.refs.filter((ref) => ref !== branch)
    const commit: GitCommit = {
      hash: hex(),
      parents: head ? [head.hash] : [],
      author: USER.name,
      email: USER.email,
      date: iso(),
      subject,
      refs: [branch]
    }
    r.log.unshift(commit)
    r.status.files = r.status.files.filter((f) => !f.staged)
    r.status.ahead += 1
    return { hash: commit.hash }
  },
  async gitPush(projectId) {
    await tick(700, 1200)
    const r = repoOf(projectId)
    const project = getProject(projectId)
    const branch = r.status.branch
    const remote = `origin/${branch}`
    const old = r.log.find((c) => c.refs.includes(remote))
    if (old) old.refs = old.refs.filter((ref) => ref !== remote)
    const tip = r.log.find((c) => c.refs.includes(branch)) || r.log[0]
    tip?.refs.splice(1, 0, remote)
    if (!r.remote.includes(remote)) r.remote.push(remote)
    const from = old?.hash.slice(0, 7) || '0000000'
    r.status = { ...r.status, upstream: remote, ahead: 0 }
    return `To github.com:annanowak/${project.name}.git\n   ${from}..${tip?.hash.slice(0, 7)}  ${branch} -> ${branch}`
  },
  async gitPull() {
    await tick(600, 1000)
    return 'Już aktualne.'
  },
  async gitHead(_cwd) {
    return undefined
  },
  async gitRestoreTo(_cwd, _sha) {},
  async commitPropose(projectId) {
    await tick(150, 300)
    return proposal(getProject(projectId))
  },
  async commitRefine(projectId, _agent, draft) {
    await delay(1400 + Math.random() * 900)
    return refine(getProject(projectId), draft)
  },
  async commitHookInstall(projectId) {
    await tick()
    return `Hook commit-msg zainstalowany: ${getProject(projectId).path}/.git/hooks/commit-msg — usuwa stopki Co-Authored-By i „Generated with” dopisywane przez agentów.`
  },

  async filesTree(projectId) {
    await tick(80, 200)
    const project = getProject(projectId)
    const kinds = new Map<string, string>()
    for (const f of repoOf(projectId).status.files)
      if (!kinds.has(f.path) || f.kind !== 'modified') kinds.set(f.path, f.kind)
    return buildTree(
      filesOf(project).filter((p) => kinds.get(p) !== 'deleted'),
      kinds
    )
  },
  async fileRead(projectId, path) {
    await tick()
    const project = getProject(projectId)
    return { content: contentOf(project, path), language: languageOf(path) }
  },
  async filePreview() {
    await tick()
    return null
  },
  async filePdfOpen() {
    await tick()
  },
  async fileWrite(projectId, path, content) {
    await tick()
    const project = getProject(projectId)
    edits.set(`${project.id}:${path}`, content)
    if (!filesOf(project).includes(path)) createdFiles.set(project.id, [...(createdFiles.get(project.id) || []), path])
  },
  async fileStat(projectId, path) {
    const project = getProject(projectId)
    if (!filesOf(project).includes(path)) return null
    const content = contentOf(project, path)
    return { mtimeMs: mockMtimes.get(`${project.id}:${path}`) || 1_700_000_000_000, size: content.length }
  },
  async searchText(projectId, query, opts = {}) {
    await tick(60, 180)
    const project = getProject(projectId)
    if (!query) return []
    const source = opts.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(source, opts.caseSensitive ? 'g' : 'gi')
    const max = opts.max || 2000
    const out: Array<{ file: string; line: number; col: number; text: string; len: number }> = []
    for (const filePath of filesOf(project)) {
      const lines = contentOf(project, filePath).split('\n')
      for (let i = 0; i < lines.length && out.length < max; i++) {
        re.lastIndex = 0
        let m: RegExpExecArray | null
        while ((m = re.exec(lines[i])) && m[0] && out.length < max)
          out.push({ file: filePath, line: i + 1, col: m.index + 1, text: lines[i].slice(0, 240), len: m[0].length })
      }
    }
    return out
  },

  async skillsState() {
    await tick()
    return skillsState()
  },
  async skillsSync() {
    await delay(1100 + Math.random() * 600)
    skillsSynced = iso()
    return skillsState()
  },
  async skillsInstalled(projectId) {
    await tick()
    const state = skillsState()
    const project = installedSkills.get(getProject(projectId).id)
    for (const skill of state.skills) {
      for (const target of ALL_TARGETS) skill.installed[target] = Boolean(project?.get(skill.name)?.has(target))
    }
    return state
  },
  async promptSkills(projectId) {
    await tick()
    const installed = installedSkills.get(getProject(projectId).id)
    return skillsState()
      .skills.filter((s) => (installed?.get(s.name)?.size ?? 0) > 0)
      .map((s) => ({ name: s.name, title: s.title, description: s.description }))
  },
  async localSkills(cwd) {
    await tick()
    return demoLocalSkills(cwd)
  },
  async localSkillText(cwd, name) {
    await tick()
    const skill = SKILLS.find((s) => s.name === name)
    if (!skill?.body) throw new Error('Nie ma już takiego skilla na tym komputerze.')
    const own = demoLocalSkills(cwd).some((s) => s.name === name && s.source === 'project')
    return { text: skill.body, folder: `${own ? '.claude' : '~/.claude'}/skills/${name}` }
  },
  async promptContext({ projectId }) {
    await tick()
    const task = localTaskList.find((t) => t.projectId === projectId && !t.archived && t.stage !== 'gotowe')
    return {
      changes: 3,
      ...(task ? { task: { key: task.key, title: task.title, stage: task.stage, dir: task.dir } } : {})
    }
  },
  async skillsInstall({ projectId, skills, targets }) {
    await delay(900 + skills.length * 120)
    const project = getProject(projectId)
    let map = installedSkills.get(project.id)
    if (!map) {
      map = new Map()
      installedSkills.set(project.id, map)
    }
    const log: string[] = []
    for (const target of targets) {
      const names: string[] = []
      for (const name of skills) {
        const set = map.get(name) || new Set<SkillTarget>()
        set.add(target)
        map.set(name, set)
        names.push(name)
      }
      log.push(
        `${target}: zainstalowano ${names.length} ${names.length === 1 ? 'skill' : 'skille'} · ${names
          .map((n) => SKILL_PATHS[target](n))
          .slice(0, 2)
          .join(', ')}${names.length > 2 ? ', …' : ''}`
      )
    }
    return log
  },
  async skillsProfile(projectId) {
    await tick()
    const project = getProject(projectId)
    return {
      root: project.path,
      profile: {
        name: project.name,
        stack: ['node'],
        languages: ['typescript'],
        packageManager: 'npm',
        frameworks: ['react'],
        commands: { install: 'npm ci', dev: 'npm run dev', test: (project.config.checks || ['npm test'])[0] },
        conventions: {
          commitStyle: 'conventional',
          commitLanguage: 'en',
          defaultBranch: project.config.baseBranch || 'main',
          notes: []
        }
      },
      workflow: {
        rel: '.tasks/workflow.md',
        text: `# Konwencje projektu\n\n- gałąź zadania: ${project.config.branchTemplate || 'feature/{key}-{slug}'}`,
        cut: false
      }
    }
  },
  async skillsProject(projectId) {
    await tick()
    return projectSkillsMock(projectId)
  },
  async skillsInit(projectId) {
    await delay(900)
    const project = getProject(projectId)
    const state = projectSkillsMock(projectId)
    const map = installedSkills.get(project.id) ?? new Map<string, Set<SkillTarget>>()
    installedSkills.set(project.id, map)
    const chosen = state.skills.filter((s) => (s.fits || s.state === 'enabled') && s.state !== 'disabled')
    for (const s of chosen) map.set(s.name, new Set<SkillTarget>(['claude', 'codex']))
    return {
      root: project.path,
      targets: ['claude', 'codex'],
      skills: chosen.map((s) => s.name),
      leftOut: state.skills
        .filter((s) => !chosen.includes(s))
        .map((s) => ({ name: s.name, why: `needs ${s.stacks[0] ?? 'nothing'}` })),
      changed: chosen.length
    }
  },
  async skillsSwitch({ projectId, action, skills }) {
    await delay(400)
    const project = getProject(projectId)
    const map = installedSkills.get(project.id) ?? new Map<string, Set<SkillTarget>>()
    installedSkills.set(project.id, map)
    const off = disabledSkills.get(project.id) ?? new Set<string>()
    disabledSkills.set(project.id, off)
    for (const name of skills) {
      if (action === 'disable') {
        map.delete(name)
        off.add(name)
      } else {
        off.delete(name)
        map.set(name, new Set<SkillTarget>(['claude', 'codex']))
      }
    }
    return [`${skills.join(', ')} ${action}d for ${project.path}`]
  },
  async skillsTrain({ projectId, agent }) {
    await tick()
    const project = getProject(projectId)
    createSim({ kind: 'shell', cwd: project.path, projectId: project.id, title: 'agent-skills init' })
    const sim = createSim({ kind: agent, cwd: project.path, projectId: project.id, title: `train-skills · ${agent}` })
    void boot(sim, 'Use the train-skills skill for this project.')
    return clone(sim.info)
  },
  async docsGenerate({ projectId, agent }) {
    await tick(400, 700)
    const project = getProject(projectId)
    const skill = installedSkills.get(project.id)?.get('project-docs')?.has('claude')
    const prompt =
      skill && agent === 'claude'
        ? '/project-docs'
        : 'W katalogu .docs/ jest szkielet dokumentacji wygenerowany z repozytorium. Uzupełnij ARCHITECTURE.md, COMMANDS.md i DEPENDENCIES.md. Na końcu zaproponuj krótki AGENTS.md — pokaż go, nie zapisuj bez mojej zgody.'
    const sim = createSim({ kind: agent, cwd: project.path, projectId: project.id, title: `.docs · ${agent}` })
    void boot(sim, prompt)
    const created = [
      '.docs/README.md',
      '.docs/ARCHITECTURE.md',
      '.docs/COMMANDS.md',
      '.docs/DEPENDENCIES.md',
      '.docs/DECISIONS.md'
    ]
    createdFiles.set(project.id, [...new Set([...(createdFiles.get(project.id) || []), ...created])])
    return { created, terminal: clone(sim.info) }
  },

  async visualCheck(input) {
    await delay(900)
    const widths = input.widths ?? [390, 900, 1440]
    const pages = input.urls.flatMap((url) =>
      widths.map((width) => ({ url, width, key: `${input.projectId} ${url} ${width}` }))
    )
    if (input.mode === 'baseline') {
      for (const page of pages) visualBaselines.add(page.key)
      return pages.map(({ url, width }) => ({ url, width, status: 'baseline' as const }))
    }
    return pages.map(({ url, width, key }, index) => {
      if (!visualBaselines.has(key)) return { url, width, status: 'no-baseline' as const }
      const height = 1800
      const changed = index === 0 ? 5200 : 0
      return {
        url,
        width,
        status: changed ? ('changed' as const) : ('passed' as const),
        diff: {
          width,
          height,
          sizeChanged: false,
          changedPixels: changed,
          totalPixels: width * height,
          ratio: changed / (width * height),
          areas: changed ? [{ x: 32, y: 160, width: 192, height: 64, pixels: changed }] : []
        }
      }
    })
  },
  async visualShot(opts) {
    if (!visualBaselines.has(`${opts.projectId} ${opts.url} ${opts.width}`)) return undefined
    const tint = opts.kind === 'after' ? '#d9e8ff' : '#eef2f7'
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${opts.width}" height="1800"><rect width="100%" height="100%" fill="${tint}"/><rect x="32" y="160" width="192" height="64" fill="${opts.kind === 'after' ? '#4a7bd0' : '#9aa7b8'}"/></svg>`
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
  },
  async visualClear(projectId) {
    const mine = [...visualBaselines].filter((key) => key.startsWith(`${projectId} `))
    for (const key of mine) visualBaselines.delete(key)
    return mine.length > 0
  },

  async auditSecurity(projectId) {
    const project = getProject(projectId)
    const started = Date.now()
    await delay(1200 + Math.random() * 600)
    const findings = clone(SECURITY_FINDINGS[stackOf(project.id)])
    const stats: Record<string, number | string> =
      stackOf(project.id) === 'py'
        ? { pliki: 214, zależności: 86 }
        : stackOf(project.id) === 'php'
          ? { pliki: 338, zależności: 752 }
          : { pliki: 412, zależności: 1184 }
    return {
      kind: 'security',
      target: project.path,
      startedAt: new Date(started).toISOString(),
      durationMs: Date.now() - started + 2400,
      score: scoreFrom(findings),
      findings,
      stats
    }
  },
  async auditWeb(url, kind) {
    const started = Date.now()
    await delay(1200 + Math.random() * 800)
    const findings = kind === 'wcag' ? clone(WCAG_FINDINGS) : seoFindings(url)
    const stats: Record<string, number | string> =
      kind === 'wcag'
        ? {
            reguły_naruszone: new Set(findings.map((f) => f.rule)).size,
            elementy: findings.length,
            do_sprawdzenia: 4,
            zaliczone: 38
          }
        : {
            tytuł: 10,
            opis: 0,
            nagłówki: 14,
            obrazy: 24,
            linki: 87,
            'waga [KB]': 3840,
            'ładowanie [ms]': 4620,
            'mapa strony': 0
          }
    const report: AuditReport = {
      kind,
      target: url,
      startedAt: new Date(started).toISOString(),
      durationMs: Date.now() - started + 3100,
      score: scoreFrom(findings),
      findings,
      stats
    }
    return report
  },
  async auditToPrompt(report, ids) {
    return auditToPrompt(report, ids)
  },

  async themesList() {
    await tick()
    const builtin: ThemeInfo[] = BUILTIN_THEMES.map((t) => ({
      id: t.id,
      label: t.label,
      source: 'builtin',
      type: t.type,
      preview: previewOf(t)
    }))
    const rest = [...FAKE_THEMES, ...downloadedThemes].map(themeInfo).toSorted((a, b) => a.label.localeCompare(b.label))
    return [...builtin, ...rest]
  },
  async themeLoad(id) {
    await tick(30, 90)
    const builtin = BUILTIN_THEMES.find((t) => t.id === id)
    if (builtin) return clone(builtin)
    const fake = [...FAKE_THEMES, ...downloadedThemes].find((t) => t.id === id)
    if (fake) return themeFrom(fake.id, fake.label, fake.type, fake.palette)
    const type = /light/i.test(id) ? 'light' : 'dark'
    return clone(BUILTIN_THEMES.find((t) => t.type === type) || BUILTIN_THEMES[0])
  },
  async marketSearch(query) {
    await tick(300, 700)
    const q = query.trim().toLowerCase()
    const found = MARKET.filter(
      (m) =>
        !q || `${m.ext.displayName} ${m.ext.description} ${m.ext.namespace} ${m.ext.name}`.toLowerCase().includes(q)
    )
    return clone((found.length ? found : MARKET).map((m) => m.ext))
  },
  async marketInstallTheme(ext) {
    await delay(1200 + Math.random() * 600)
    const entry = MARKET.find((m) => m.ext.id === ext.id)
    const themes = entry?.themes || [{ label: ext.displayName, type: 'dark' as const, palette: PALETTES.darkModern }]
    const added = themes.map((t): FakeTheme => ({
      id: `downloaded:${ext.id}:${t.label}`,
      label: t.label,
      source: 'downloaded',
      type: t.type,
      extension: ext.id,
      palette: t.palette
    }))
    for (const theme of added) if (!downloadedThemes.some((d) => d.id === theme.id)) downloadedThemes.push(theme)
    return added.map(themeInfo)
  },
  async extensionsInstalled() {
    await tick()
    return clone(INSTALLED_EXTENSIONS)
  },
  async extensionInstallInEditor(id, editor) {
    await delay(900 + Math.random() * 600)
    if (!/^[\w-]+\.[\w.-]+$/.test(id)) throw new Error('Nieprawidłowy identyfikator rozszerzenia.')
    return `Rozszerzenie „${id}” zainstalowane w ${EDITOR_NAME[editor]}.`
  },

  async pipelinesList() {
    await tick()
    return clone(pipelines)
  },
  async pipelineSave(p) {
    await tick()
    const clean = normalizePipeline({ ...clone(p), layout: pruneLayout(p.layout, p.steps) })
    pipelines = upsertPipeline(pipelines, clean)
    return clone(clean)
  },
  async pipelineRemove(id) {
    await tick()
    pipelines = pipelines.filter((p) => p.id !== id)
  },
  async pipelineRun({ pipelineId, projectId, goal, tags, subject }) {
    await tick(200, 400)
    const pipeline = pipelines.find((p) => p.id === pipelineId)
    if (!pipeline) throw new Error('Nie ma takiego potoku.')
    const project = getProject(projectId)
    const id = hex(Math.random, 8)
    const run: PipelineRun = {
      id,
      pipelineId,
      projectId,
      goal,
      status: 'running',
      startedAt: iso(),
      steps: pipeline.steps.map((s) => ({ stepId: s.id, status: 'pending', output: '' })),
      handoffFile: `${project.path}/.skribly/runs/${id}/handoff.md`
    }
    if (tags?.length) run.tags = tags
    if (subject) run.subject = subject
    liveRuns.set(id, run)
    publishRun(run)
    void runPipeline(run, pipeline, project)
    return clone(run)
  },
  async pipelineStop(runId) {
    const run = liveRuns.get(runId)
    if (!run) return
    stoppedRuns.add(runId)
    for (const s of run.steps) {
      if (s.status === 'running' || s.status === 'pending') {
        s.status = 'skipped'
        if (s.startedAt) s.finishedAt = iso()
      }
    }
    run.status = 'stopped'
    run.finishedAt = iso()
    finishRun(run)
  },
  async pipelineResume(runId) {
    await tick()
    const run = liveRuns.get(runId) ?? history().find((r) => r.id === runId)
    if (!run || run.status !== 'paused') throw new Error('Wznowić można tylko wstrzymany przebieg.')
    const pipeline = pipelines.find((p) => p.id === run.pipelineId)
    if (!pipeline) throw new Error('Nie ma takiego potoku.')
    for (const s of run.steps) if (s.status !== 'done') s.status = 'pending'
    run.status = 'running'
    delete run.finishedAt
    stoppedRuns.delete(runId)
    liveRuns.set(runId, run)
    publishRun(run)
    void runPipeline(run, pipeline, getProject(run.projectId))
    return clone(run)
  },
  async pipelineRuns() {
    await tick()
    return clone([...liveRuns.values(), ...history()])
  },
  async pipelineWaiting() {
    return []
  },
  async harnessState() {
    await tick()
    const today = localDay(Date.now())
    const prices = effectivePrices(settings.cost.overrides)
    const cost = emptyCost()
    let tokens = 0
    for (const row of usageBoardDemo(30).rows) {
      if (row.date !== today) continue
      tokens += sumKinds(row, DEFAULT_KINDS)
      addCost(cost, rowCost(row, row.agent, row.model, prices, requestUsd(settings.cost)))
    }
    const working = [...sims.values()].filter((s) => s.info.kind !== 'shell' && s.info.status === 'working')
    const runs = [...liveRuns.values()].filter((r) => r.status === 'running').map((r) => r.id)
    return {
      day: today,
      today: dayTotals(demoDay, today, [...working.map((s) => s.info.id), ...demoChats, ...runs]),
      chats: demoChats.size,
      runs: runs.length,
      questions: [],
      use: { tokens, usd: cost.total, unpriced: cost.unpriced }
    }
  },
  async pipelineAnswer() {
    throw new Error('To pytanie już nie czeka na odpowiedź.')
  },
  async pipelineWithdraw() {
    throw new Error('To pytanie już nie czeka na odpowiedź.')
  },
  async scheduleList() {
    return demoSchedules
  },
  async scheduleSave(input) {
    const schedule = parseSchedule(Object.assign({ id: crypto.randomUUID() }, input))
    if (!schedule) throw new Error('Niepoprawny harmonogram.')
    demoSchedules = [...demoSchedules.filter((item) => item.id !== schedule.id), schedule]
    return schedule
  },
  async scheduleRemove(id) {
    demoSchedules = demoSchedules.filter((item) => item.id !== id)
    return demoSchedules
  },
  async limitBrakeLift(target) {
    await tick()
    if (target.kind === 'schedule') {
      const schedule = demoSchedules.find((s) => s.id === target.id)
      if (!schedule?.hold) return false
      delete schedule.hold
      emitLocal('schedule:list', clone(demoSchedules))
      return true
    }
    if (target.kind === 'pipeline') {
      const run = liveRuns.get(target.id)
      if (!run?.hold) return false
      delete run.hold
      for (const s of run.steps) if (s.hold) delete s.hold
      publishRun(run)
      return true
    }
    return liftMockQueueItem(target.id)
  },

  async pluginsCatalog(_projectId, force) {
    await tick(force ? 700 : 150, force ? 1200 : 300)
    const catalog: PluginCatalog = {
      cli: `${HOME}/.local/bin/claude`,
      installed: clone(plugins.filter((p) => p.installed || demoHas('many-plugins'))),
      available: clone(plugins.filter((p) => !p.installed && !demoHas('many-plugins')))
    }
    return catalog
  },
  async pluginToggle({ id, enabled, scope }) {
    await tick(200, 400)
    const p = pluginById(id)
    p.enabled = enabled
    p.scope = scope
  },
  async pluginInstall({ id, scope }) {
    await delay(1100 + Math.random() * 800)
    const p = pluginById(id)
    Object.assign(p, { installed: true, enabled: true, scope, version: p.version || '1.0.0' })
    return `Zainstalowano ${p.title} (${id}) w zakresie ${scope}.`
  },
  async pluginUninstall({ id, scope }) {
    await tick(400, 700)
    const p = pluginById(id)
    Object.assign(p, { installed: false, enabled: false, scope: undefined })
    return `Odinstalowano ${p.title} (${id}) z zakresu ${scope}.`
  },
  async extPlugins() {
    await tick()
    return demoPlugins.map((p) => structuredClone(p))
  },
  async extPluginEnable(name, granted) {
    await tick()
    const p = demoPlugins.find((x) => x.name === name)
    if (p) Object.assign(p, { enabled: true, changed: false, granted })
    return demoPlugins.map((x) => structuredClone(x))
  },
  async extPluginDisable(name) {
    await tick()
    const p = demoPlugins.find((x) => x.name === name)
    if (p) Object.assign(p, { enabled: false, running: false })
    return demoPlugins.map((x) => structuredClone(x))
  },
  async extPluginRemove(name) {
    await tick()
    demoPlugins.splice(
      demoPlugins.findIndex((x) => x.name === name),
      1
    )
    return demoPlugins.map((x) => structuredClone(x))
  },
  async extPluginInvoke(name, kind, key) {
    await tick()
    const p = demoPlugins.find((x) => x.name === name)
    if (!p?.enabled) throw new Error('Ta wtyczka nie jest włączona. Przejrzyj ją i włącz, zanim jej użyjesz.')
    p.running = true
    return kind === 'statusItems' ? 'Zostało dni: 3' : { ok: true, key }
  },
  async extPluginReview(name) {
    await tick()
    return {
      name,
      tree: '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
      diff: 'diff --git a/lib/index.mjs b/lib/index.mjs\n+export default { activate: () => ({}) }\n',
      cut: false,
      history: [
        { sha: 'a1b2c3d4e5f6a7b8c9d0', date: '2026-12-04T12:00:00+01:00', subject: 'enable 0.1.0', enabled: true }
      ]
    }
  },
  async extPluginRollback(name) {
    await tick()
    const p = demoPlugins.find((x) => x.name === name)
    if (p) Object.assign(p, { enabled: false, running: false })
    return demoPlugins.map((x) => structuredClone(x))
  },
  async extPluginTest() {
    await tick(400, 700)
    return { command: 'node --test', code: 0, output: '# tests 3\n# pass 3\n', sandbox: { kind: 'macos' as const } }
  },
  async extPluginSandbox() {
    return { kind: 'macos' as const }
  },
  async extPluginPageShow() {
    await tick()
    return 'about:blank'
  },
  async extPluginPageMove() {},
  async extBuildStart(request) {
    await tick()
    return {
      id: 'demo-build',
      name: request.name,
      wish: request.wish,
      agent: request.agent,
      change: Boolean(request.change),
      terminal: 'demo-build-pane',
      startedAt: Date.now(),
      minutes: request.minutes,
      budget: request.budget,
      cost: 0,
      costKnown: request.agent === 'claude',
      phase: 'running',
      steps: 0,
      ...(request.agent === 'claude' ? { sandbox: { kind: 'macos' as const } } : {})
    }
  },
  async extBuildStop() {
    return undefined
  },
  async extBuildState() {
    return undefined
  },
  async extBuildDismiss() {},
  async extPluginPageFocus() {},
  async extPluginPageClose() {},
  async mcpList(projectId) {
    await tick()
    return mcpServers(projectId)
  },
  async mcpToggle({ server, enabled }) {
    await tick()
    mcpState.set(mcpKey(server), enabled)
  },
  async mcpPlan({ server }) {
    await tick()
    if (!server.enabled) return { envNames: [], headerNames: [], blocked: 'disabled' }
    const remote = /^https?:/.test(server.target)
    return remote
      ? { url: server.target, envNames: [], headerNames: server.name === 'github' ? ['Authorization'] : [] }
      : {
          command: server.target,
          cwd: server.scope === 'user' ? HOME : `${HOME}/projects/transit-board`,
          envNames: server.name === 'sentry' ? ['SENTRY_ACCESS_TOKEN'] : [],
          headerNames: []
        }
  },
  async mcpTest({ server }) {
    await tick(500, 900)
    if (!server.enabled) return { ok: false, ms: 0, tools: [], reason: 'disabled' }
    if (server.name === 'linear') return { ok: false, ms: 20000, tools: [], reason: 'auth', detail: 'HTTP 401' }
    if (server.name === 'postgres')
      return {
        ok: false,
        ms: 310,
        tools: [],
        reason: 'exit',
        detail: 'exit code 1: connection refused (127.0.0.1:5432)'
      }
    const tools: Record<string, string[]> = {
      playwright: ['browser_navigate', 'browser_click', 'browser_snapshot', 'browser_type', 'browser_take_screenshot'],
      'chrome-devtools': ['take_snapshot', 'click', 'navigate_page', 'list_console_messages'],
      context7: ['resolve-library-id', 'get-library-docs'],
      figma: ['get_design_context', 'get_screenshot'],
      github: ['create_issue', 'list_pull_requests', 'get_file_contents', 'search_code'],
      sentry: ['search_issues', 'get_issue_details', 'search_events']
    }
    const list = tools[server.name] || ['ping']
    return {
      ok: true,
      ms: 180 + ((server.name.length * 37) % 400),
      tools: list,
      serverName: server.name,
      serverVersion: '1.4.0'
    }
  },
  async mcpCopyPreview({ server, toAgent, toScope }) {
    await tick()
    if (toAgent === server.agent && toScope === server.scope)
      throw new Error('To ten sam wpis — wybierz innego agenta albo zakres.')
    const targetFile =
      toAgent === 'codex' ? `${HOME}/.codex/config.toml` : mcpFile(toAgent, toScope)(`${HOME}/projects/transit-board`)
    const remote = /^https?:/.test(server.target)
    const entry =
      toAgent === 'codex'
        ? remote
          ? `[mcp_servers.${server.name}]\nurl = "${server.target}"`
          : `[mcp_servers.${server.name}]\ncommand = "npx"\nargs = ["-y", "..."]`
        : JSON.stringify(
            { [server.name]: remote ? { url: server.target } : { command: 'npx', args: ['-y', '...'] } },
            null,
            2
          )
    return { file: targetFile, entry, exists: false, backup: `${targetFile}.skribly-backup-<data>` }
  },
  async mcpCopyApply({ toAgent, toScope }) {
    await tick(300, 500)
    const targetFile =
      toAgent === 'codex' ? `${HOME}/.codex/config.toml` : mcpFile(toAgent, toScope)(`${HOME}/projects/transit-board`)
    return { file: targetFile, backup: `${targetFile}.skribly-backup-20261111-120000` }
  },
  async mcpAdd({ agents, scope, projectId, spec }) {
    await tick(300, 600)
    const name = spec.name.trim()
    if (!/^[\w.-]+$/.test(name)) throw new Error('Nazwa serwera może zawierać litery, cyfry, kropkę, „-” i „_”.')
    if (!agents.length) throw new Error('Wybierz co najmniej jednego agenta.')
    const project = findProject(projectId)
    if (scope !== 'user' && !project)
      throw new Error('Wybierz projekt — ten zakres zapisuje ustawienia w jego katalogu.')
    const target = mcpTarget(spec)
    const saved: string[] = []
    for (const agent of agents) {
      const agentScope: PluginScope = agent === 'codex' ? 'user' : scope
      const fileOf = mcpFile(agent, agentScope)
      mcpSeeds = mcpSeeds.filter(
        (s) =>
          !(
            s.name === name &&
            s.agent === agent &&
            s.scope === agentScope &&
            (agentScope === 'user' || s.projectId === project?.id)
          )
      )
      mcpSeeds.push({
        name,
        agent,
        scope: agentScope,
        transport: spec.transport,
        target,
        file: fileOf,
        enabled: true,
        projectId: agentScope === 'user' ? undefined : project?.id
      })
      saved.push(`${agent} (${agentScope}): ${tilde(fileOf(project?.path || HOME))}`)
    }
    return saved
  },
  async mcpRemove({ server, projectId }) {
    await tick(200, 400)
    const path = findProject(projectId)?.path || HOME
    const before = mcpSeeds.length
    mcpSeeds = mcpSeeds.filter(
      (s) =>
        !(
          s.name === server.name &&
          s.agent === server.agent &&
          s.scope === server.scope &&
          s.file(path) === server.file
        )
    )
    if (mcpSeeds.length === before) throw new Error(`Nie ma serwera ${server.name} w ${server.file}.`)
    mcpState.delete(mcpKey(server))
  },
  async designDownloads() {
    await tick()
    return clone(designFiles)
  },
  async designImport({ projectId, agent, file: source }) {
    await tick(500, 900)
    const project = getProject(projectId)
    const chosen = source || designFiles[0]?.file
    if (!chosen) return null
    const base = basename(chosen).replace(/\.[^.]+$/, '')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
    const dir = `${project.path}/.skribly/design/${slug(base) || 'design'}-${stamp}`
    const rel = dir.slice(project.path.length + 1)
    const files = 23
    const prompt = `W ${rel} jest paczka z Claude Design (${files} plików, zacznij od HANDOFF.md). Wdroż ten projekt w tej aplikacji. Najpierw przejrzyj paczkę i istniejący kod, wypisz krótki plan i poczekaj na moje „ok”.`
    const sim = createSim({
      kind: agent,
      cwd: project.path,
      projectId: project.id,
      title: `Design · ${base}`.slice(0, 48)
    })
    void boot(sim, prompt)
    if (!designFiles.some((d) => d.file === chosen)) {
      const entry: DesignDownload = { file: chosen, name: basename(chosen), date: iso() }
      designFiles = [entry, ...designFiles]
      emitLocal('design:download', entry)
    }
    return { dir, files, terminal: clone(sim.info) }
  },

  async usageBoard(period) {
    await tick(120, 260)
    if (demoHas('board-error')) throw new Error('Nie udało się odczytać plików sesji.')
    const board = usageBoardDemo(period)
    if (!demoHas('board-empty')) return board
    return {
      ...board,
      rows: [],
      coverage: board.coverage.map((c) =>
        c.status === 'measured' ? Object.assign({}, c, { status: 'none' as const, records: 0 }) : c
      )
    }
  },

  async historyList() {
    await tick(120, 260)
    if (demoHas('history-error')) throw new Error('Nie udało się odczytać plików sesji.')
    const result = historyDemo()
    return demoHas('history-empty') ? { ...result, sessions: [] } : result
  },

  async historySearch(filter) {
    await tick(120, 260)
    const terms = searchTerms(filter.query)
    const sessions = terms.length ? historyDemo().sessions.filter((s) => matchesScope(s, filter)) : []
    const matches = sessions.flatMap((s) => {
      const hits = new MessageHits(terms)
      for (const message of historyMessagesDemo(s)) hits.add(message)
      return hits.match(s.key) ?? []
    })
    return { matches, searched: sessions.length, total: sessions.length }
  },

  async historyResume(agent, id) {
    const session = historyDemo().sessions.find((x) => x.agent === agent && x.id === id)
    if (!session?.exists) throw new Error('Folderu tej sesji już nie ma.')
    return mockApi.termCreate({
      kind: agent,
      cwd: session.cwd,
      projectId: projects.find((p) => p.path === session.project)?.id,
      resume: id
    })
  },

  ...createWorkMockApi({
    history: () => historyDemo().sessions,
    panes: () => [...sims.values()].map((s) => clone(s.info)),
    projects: () => projects,
    demo: demoHas,
    tick
  }),

  async historyTranscript(agent, id) {
    await tick(60, 140)
    if (!settings.historyTranscript)
      throw new Error('Wczytywanie wcześniejszych wiadomości jest wyłączone w ustawieniach.')
    const session = historyDemo().sessions.find((x) => x.agent === agent && x.id === id)
    if (!session) throw new Error('Tej sesji nie ma już na liście. Odśwież listę.')
    return historyMessagesDemo(session)
  },

  async claudeLive() {
    await tick(60, 140)
    const open = historyDemo().sessions.find((s) => s.agent === 'claude')
    return open ? { [open.id]: 'idle' as const } : {}
  },

  async cloudSend() {
    await tick(200, 400)
    return { ok: true }
  },

  async chatPicker(agent, projectId) {
    const project = projects.find((p) => p.id === projectId)
    if (!project) throw new Error('Wybierz najpierw projekt.')
    return mockApi.termCreate({ kind: agent, cwd: project.path, projectId })
  },

  async usageBoardExport(csv) {
    await tick(40, 80)
    return csv ? `${HOME}/skribly-usage.csv` : null
  },

  async agentHooks(action, agent = 'claude') {
    if (action === 'install') mockHooks[agent] = 'installed'
    if (action === 'remove') mockHooks[agent] = 'none'
    return {
      agents: {
        claude: { status: mockHooks.claude, file: `${HOME}/.claude/settings.json` },
        gemini: { status: mockHooks.gemini, file: `${HOME}/.gemini/settings.json` },
        codex: { status: mockHooks.codex, file: `${HOME}/.codex/hooks.json` },
        cursor: { status: mockHooks.cursor, file: `${HOME}/.cursor/hooks.json` }
      },
      nodeAvailable: true,
      listening: Object.values(mockHooks).some((s) => s !== 'none')
    }
  },
  async networkLedger() {
    const now = Date.now()
    return [
      {
        id: 'pull-requests',
        host: 'api.github.com',
        blocked: false,
        first: now - 3_600_000,
        last: now - 120_000,
        bytesOut: 256,
        bytesIn: 4096
      },
      {
        id: 'updates',
        host: 'github.com',
        blocked: false,
        first: now - 7_200_000,
        last: now - 7_200_000,
        bytesOut: 0,
        bytesIn: 1024
      }
    ]
  },
  async networkLedgerExport(format: 'json' | 'csv') {
    return `${HOME}/skribly-network-ledger.${format}`
  },
  async costSummary() {
    await tick(60, 140)
    const prices = effectivePrices(settings.cost.overrides)
    const day = localDay(Date.now())
    const month = day.slice(0, 7)
    const out = {
      day,
      month,
      total: costPair(),
      agents: { claude: costPair(), codex: costPair(), copilot: costPair() }
    }
    for (const row of usageBoardDemo(30).rows) {
      if (!row.date.startsWith(month)) continue
      const c = rowCost(row, row.agent, row.model, prices, requestUsd(settings.cost))
      addCost(out.total.month, c)
      addCost(out.agents[row.agent].month, c)
      if (row.date === day) {
        addCost(out.total.today, c)
        addCost(out.agents[row.agent].today, c)
      }
    }
    return out
  },

  async costRates() {
    await tick(60, 140)
    if (settings.cost.ecb && !settings.cost.ecbRates) throw new Error('Wersja demonstracyjna nie pobiera kursów EBC.')
    return clone(settings)
  },

  async dashboard() {
    await tick(150, 300)
    const activity = new Map<string, number>()
    for (let i = 13; i >= 0; i--) activity.set(new Date(Date.now() - i * DAY).toISOString().slice(0, 10), 0)
    const recent: DashboardData['recent'] = []
    for (const project of projects) {
      for (const c of repoOf(project.id).log) {
        if (c.email !== USER.email) continue
        const day = c.date.slice(0, 10)
        if (!activity.has(day)) continue
        activity.set(day, (activity.get(day) || 0) + 1)
        recent.push({
          projectId: project.id,
          project: project.name,
          subject: c.subject,
          date: c.date,
          hash: c.hash.slice(0, 7)
        })
      }
    }
    const agents = [...sims.values()].filter((s) => s.info.kind !== 'shell')
    return {
      projects: projects.length,
      runningAgents: agents.filter((s) => s.info.status === 'working').length,
      waitingAgents: agents.filter((s) => s.info.status === 'blocked' || s.info.status === 'done').length,
      openTasks: localTaskList.filter((t) => t.stage !== 'gotowe').length,
      commitsWeek: [...activity.values()].slice(-7).reduce((s, n) => s + n, 0),
      activity: [...activity.entries()].map(([date, commits]) => ({ date, commits })),
      usage: usageDays(),
      recent: recent.toSorted((a, b) => b.date.localeCompare(a.date)).slice(0, 10)
    }
  },
  async browserDevTools() {},
  async browserDevToolsClose() {},
  async browserPick() {
    return undefined
  },
  async shotSave(projectId) {
    await tick()
    const base = projectId ? `${getProject(projectId).path}/.skribly/shots` : `${DATA_DIR}/shots`
    return `${base}/podglad-${new Date().toISOString().replace(/[:.]/g, '-')}.png`
  },

  async updateCheck() {
    await tick(400, 800)
    return { status: 'none', version: APP_VERSION, message: 'Masz najnowszą wersję.' }
  },
  async updateState() {
    return { status: 'idle' }
  },
  async updateInstall() {},

  async i18nTranslate(lang, texts) {
    const keys = [...new Set(texts.map(normalizeKey))]
    const cache = readStored<Record<string, string>>(`skribly.demo.i18n.${lang}`) || {}
    const bundled: Record<string, string> =
      lang === 'en' ? ((await import('../i18n/en.json')).default as Record<string, string>) : {}
    const missing = keys.filter((k) => !(k in cache) && !(k in bundled))
    if (missing.length && navigator.onLine) {
      try {
        const get = fetchJsonWith(fetch, 8000)
        Object.assign(
          cache,
          await translateTexts(lang, missing, (url, form) => get(form ? `${url}&${new URLSearchParams(form)}` : url))
        )
        writeStored(`skribly.demo.i18n.${lang}`, cache)
      } catch {}
    }
    const all = { ...cache, ...bundled }
    return Object.fromEntries(keys.filter((k) => k in all).map((k) => [k, all[k]]))
  },
  async i18nCache(lang) {
    return readStored<Record<string, string>>(`skribly.demo.i18n.${lang}`) || {}
  },
  async i18nClear(lang) {
    writeStored(`skribly.demo.i18n.${lang}`, {})
  },
  async i18nUserLanguages() {
    return Object.values(readStored<Record<string, UserLanguage>>('skribly.demo.languages') || {})
  },
  async i18nUserLanguageSave(language) {
    const en = (await import('../i18n/en.json')).default as Record<string, string>
    const check = checkTranslation(en, language.strings, language.code)
    if (hasErrors(check)) throw new Error(`Tłumaczenie ma błędy (${check.problems.length}).`)
    const saved: UserLanguage = { ...language, strings: check.strings, updated: new Date().toISOString() }
    writeStored('skribly.demo.languages', {
      ...readStored<Record<string, UserLanguage>>('skribly.demo.languages'),
      [saved.code]: saved
    })
    return saved
  },
  async i18nUserLanguageDelete(code) {
    const all = { ...readStored<Record<string, UserLanguage>>('skribly.demo.languages') }
    delete all[code]
    writeStored('skribly.demo.languages', all)
  },
  async i18nExportFile(fileName, content) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' }))
    link.download = fileName
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    return `${HOME}/Downloads/${fileName}`
  },
  async i18nOnline() {
    if (!navigator.onLine) return false
    try {
      await fetch(googleUrl('en', 'tak'), { mode: 'no-cors', signal: AbortSignal.timeout(4000) })
      return true
    } catch {
      return false
    }
  },

  async cursorInfo() {
    await tick()
    return {
      app: '/Applications/Cursor.app',
      cli: '/usr/local/bin/cursor',
      agent: `${HOME}/.local/bin/cursor-agent`,
      agentVersion: '2026.10.20',
      installCommand: 'curl https://cursor.com/install -fsS | bash',
      isEditor: settings.editor === 'cursor'
    }
  },
  async herdrSnapshot() {
    await tick()
    if (demoHas('herdr-error')) throw new Error('Herdr odpowiedział czymś, czego nie da się odczytać.')
    if (demoHas('herdr-missing')) return { status: 'missing', workspaces: [] }
    if (demoHas('herdr-stopped')) return { status: 'stopped', version: '0.9.5', workspaces: [] }
    if (demoHas('herdr-empty')) return { status: 'ready', version: '0.9.5', workspaces: [] }
    return {
      status: 'ready',
      version: '0.9.5',
      workspaces: [
        {
          id: 'w1',
          label: 'GitHub',
          number: 1,
          focused: true,
          state: 'blocked',
          paneCount: 2,
          agents: [
            {
              paneId: 'w1:p1',
              name: 'claude',
              kind: 'claude',
              state: 'blocked',
              cwd: `${HOME}/Developer/GitHub`,
              focused: true
            }
          ]
        },
        {
          id: 'w2',
          label: 'Skribly night',
          number: 2,
          focused: false,
          state: 'working',
          paneCount: 4,
          agents: [
            {
              paneId: 'w2:p2',
              name: 'codex',
              kind: 'codex',
              state: 'working',
              cwd: `${HOME}/Developer/GitHub/skribly`,
              focused: false
            },
            {
              paneId: 'w2:p4',
              name: 'copilot',
              kind: 'copilot',
              state: 'done',
              cwd: `${HOME}/Developer/GitHub/skribly`,
              focused: false
            }
          ]
        }
      ]
    }
  },
  async herdrFocus() {
    await tick()
  },
  async herdrPrompt() {
    await tick()
  },
  async additionsList(projectId) {
    await tick()
    const project = findProject(projectId)
    const refused = demoHas('extensions-refused')
    const issues = demoHas('extensions-issues')
    const items: AdditionItem[] = mockAdditions
      .filter((a) => !demoHas('extensions-empty') && !(refused && a.id.startsWith('t-')))
      .map((a) => {
        const changed = issues && MOCK_CHANGED.has(a.id)
        const item: AdditionItem = Object.assign(clone(a), {
          location: a.id.startsWith('t-') ? ('team' as const) : ('user' as const),
          writable: !a.id.startsWith('t-'),
          enabled: !changed && Boolean(projectId && mockEnabled.get(a.id)?.has(projectId)),
          tokens: a.kind === 'skill' ? additionTokens(a, 2_480) : additionTokens(a)
        })
        if (changed) item.changed = true
        return item
      })
    return {
      items,
      technologies: project
        ? [
            { id: 'node', name: technologyName('node'), evidence: 'package.json' },
            { id: 'react', name: technologyName('react'), evidence: 'package.json: react' },
            { id: 'typescript', name: technologyName('typescript'), evidence: 'tsconfig.json' }
          ]
        : [],
      userDir: `${HOME}/Library/Application Support/Skribly Agent/extensions`,
      teamDir: project ? `${project.path}/.skribly/extensions` : undefined,
      teamWritable: true,
      ignored: issues ? 2 : 0,
      ...(refused ? { teamRefused: true } : {})
    }
  },
  async additionSave(input, opts) {
    await tick()
    const checked = checkAddition(
      input,
      (id) =>
        id === 'shell' ||
        [
          'claude',
          'codex',
          'cursor',
          'gemini',
          'opencode',
          'aider',
          'copilot',
          'amp',
          'droid',
          'qwen',
          'goose',
          'crush',
          'kimi',
          'grok',
          'antigravity'
        ].includes(id) ||
        id.startsWith('custom:')
    )
    if (checked.kind === 'skill' && !input.id)
      throw new AdditionError('Importu folderu skilla nie da się pokazać w wersji demo.')
    const old = input.id ? mockAdditions.find((a) => a.id === input.id) : undefined
    const addition: Addition = {
      id: old?.id ?? `${input.location === 'team' ? 't' : 'u'}-${Math.random().toString(36).slice(2, 10)}`,
      ...checked,
      origin: old?.origin ?? { type: input.location === 'team' ? 'team' : 'created' },
      addedAt: old?.addedAt ?? new Date().toISOString(),
      ...(old ? { updatedAt: new Date().toISOString() } : {})
    }
    if (old) mockAdditions[mockAdditions.indexOf(old)] = addition
    else mockAdditions.push(addition)
    if (opts?.enable && opts.projectId)
      mockEnabled.set(addition.id, new Set([...(mockEnabled.get(addition.id) ?? []), opts.projectId]))
    return {
      ...clone(addition),
      location: addition.id.startsWith('t-') ? 'team' : 'user',
      writable: true,
      enabled: Boolean(opts?.projectId && mockEnabled.get(addition.id)?.has(opts.projectId))
    }
  },
  async additionCheck(id) {
    await tick()
    const hit = mockAdditions.find((a) => a.id === id)
    if (!hit) throw new AdditionError('Nie znaleziono dodatku do sprawdzenia.')
    return checkReport(hit, (agent) => ['claude', 'codex', 'cursor', 'gemini'].includes(agent))
  },
  async additionRemove(id) {
    await tick()
    const at = mockAdditions.findIndex((a) => a.id === id)
    if (at >= 0) mockAdditions.splice(at, 1)
    mockEnabled.delete(id)
  },
  async additionEnable({ id, projectId, enabled }) {
    await tick()
    const set = mockEnabled.get(id) ?? new Set<string>()
    if (enabled) set.add(projectId)
    else set.delete(projectId)
    mockEnabled.set(id, set)
  },
  async additionPickSkillFolder() {
    await tick()
    return `${HOME}/skills/review-skill`
  },
  async additionsExport() {
    await tick()
    return `${HOME}/Downloads/skribly-additions.json`
  },
  async additionsImportPick() {
    await tick()
    return {
      file: `${HOME}/Downloads/team-additions.json`,
      items: [
        { name: 'Review checklist', kind: 'prompt', scope: { kind: 'agents' }, exists: false },
        { name: 'No default exports', kind: 'rule', scope: { kind: 'tech', id: 'typescript' }, exists: false }
      ]
    }
  },
  async additionsImportApply() {
    await tick()
    return 2
  },
  async transferSections() {
    await tick()
    return [
      { id: 'projects', count: 6 },
      { id: 'pipelines', count: 3 },
      { id: 'extensions', count: 9 },
      { id: 'settings', count: 22 },
      { id: 'tasks', count: 4 },
      { id: 'usage', count: 371 }
    ]
  },
  async transferExport(sections) {
    await tick(300, 600)
    return {
      file: `${HOME}/Downloads/skribly-export-2026-11-11.zip`,
      sections: sections.map((id) => ({ id, count: 3 }))
    }
  },
  async transferImportPick() {
    await tick()
    return {
      file: `${HOME}/Downloads/skribly-export-2026-11-11.zip`,
      manifest: {
        format: 'skribly-export',
        version: 1,
        appVersion: '1.0.412',
        createdAt: '2026-11-11T09:30:00.000Z',
        platform: 'darwin',
        sections: {
          projects: { file: 'projects.json', count: 3 },
          pipelines: { file: 'pipelines.json', count: 1 },
          extensions: { file: 'extensions.json', count: 2 },
          settings: { file: 'settings.json', count: 22 }
        }
      },
      changes: [
        {
          id: 'projects:~/code/timetable',
          section: 'projects',
          label: 'timetable',
          detail: '~/code/timetable',
          status: 'new'
        },
        {
          id: 'projects:~/code/web',
          section: 'projects',
          label: 'web',
          detail: '~/code/web (u Ciebie: site)',
          status: 'differs'
        },
        {
          id: 'projects:~/code/api',
          section: 'projects',
          label: 'api',
          detail: '~/code/api',
          status: 'same'
        },
        { id: 'pipelines:release', section: 'pipelines', label: 'Wydanie (4)', status: 'new' },
        {
          id: 'extensions:rule:agents:No default exports',
          section: 'extensions',
          label: 'No default exports (rule, agents)',
          status: 'new'
        },
        {
          id: 'extensions:switches',
          section: 'extensions',
          label: 'Przełączniki projektów: 2',
          status: 'info',
          note: 'Zostają wyłączone. Włączasz je sam, bo dodatek wpływa na to, co robi agent.'
        },
        { id: 'settings:fontSize', section: 'settings', label: 'fontSize', detail: '15', status: 'differs' },
        {
          id: 'settings:controlApi',
          section: 'settings',
          label: 'controlApi',
          status: 'blocked',
          note: 'To ustawienie nie jest przenoszone z archiwum.'
        }
      ]
    }
  },
  async transferImportApply({ take }) {
    await tick(300, 600)
    return {
      applied: take.length,
      skipped: 0,
      backup: `${HOME}/Library/Application Support/Skribly/backups/import-2026-11-11T09-45-00-000Z`
    }
  },
  async importSources() {
    await tick()
    return [
      {
        id: 'herdr-app',
        name: 'Herdr (aplikacja)',
        found: true,
        detail: '~/.local/state/herdr-core, ~/.config/herdr-app'
      },
      { id: 'herdr-terminal', name: 'Herdr (terminal)', found: false, detail: 'Nie znaleziono plików Herdr.' },
      { id: 'agent-files', name: 'Agenci (reguły, polecenia, skille, MCP)', found: true, detail: 'Znaleziono 5.' }
    ]
  },
  async importSourcePreview(id) {
    await tick()
    if (id === 'agent-files')
      return {
        source: id,
        warnings: [],
        items: [
          {
            id: 'ext:claude:rule:CLAUDE.md',
            kind: 'extension',
            label: 'CLAUDE.md (Claude Code)',
            detail: 'Reply in the language of the question.',
            from: `${HOME}/.claude/CLAUDE.md`,
            status: 'new'
          },
          {
            id: 'ext:claude:prompt:review',
            kind: 'extension',
            label: 'review (Claude Code)',
            detail: 'Review the staged diff.',
            from: `${HOME}/.claude/commands/review.md`,
            status: 'new'
          },
          {
            id: 'ext:cursor:mcp:docs',
            kind: 'extension',
            label: 'docs (Cursor)',
            detail: 'npx -y docs-mcp',
            from: `${HOME}/.cursor/mcp.json`,
            status: 'new',
            note: 'Wartości zmiennych (1) nie są czytane. Zostają same nazwy.'
          },
          {
            id: 'ext:codex:rule:AGENTS.md',
            kind: 'extension',
            label: 'AGENTS.md (Codex)',
            detail: '••••••',
            from: `${HOME}/.codex/AGENTS.md`,
            status: 'blocked',
            note: 'Tekst wygląda na sekret. Nie zostanie zaimportowany.'
          },
          {
            id: 'ext:gemini:prompt:plan',
            kind: 'extension',
            label: 'plan (Gemini CLI)',
            detail: 'Plan the change.',
            from: `${HOME}/.gemini/commands/plan.toml`,
            status: 'exists'
          }
        ]
      }
    return {
      source: id,
      warnings: [],
      items: [
        {
          id: 'project:~/code/timetable',
          kind: 'project',
          label: 'timetable',
          detail: '~/code/timetable',
          from: id,
          status: 'new'
        },
        {
          id: 'preset:sp1',
          kind: 'preset',
          label: 'timetable',
          detail: 'ui: ui (claude); ui: tests (shell); agent: reviewer (codex)',
          from: id,
          status: 'new'
        },
        {
          id: 'project:/Volumes/work/legacy',
          kind: 'project',
          label: 'legacy',
          detail: '/Volumes/work/legacy',
          from: id,
          status: 'blocked',
          note: 'Folder jest poza Twoim folderem domowym. Dodaj go ręcznie w Projektach.'
        }
      ]
    }
  },
  async importSourceApply(_id, items) {
    await tick(300, 600)
    return {
      projects: items.filter((i) => i.startsWith('project:')).length,
      presets: items.filter((i) => i.startsWith('preset:')).length,
      extensions: items.filter((i) => i.startsWith('ext:')).length,
      skipped: []
    }
  },
  async sessionPresetsList() {
    await tick()
    return [
      {
        id: 'herdr-app:sp1',
        name: 'timetable',
        source: 'herdr-app',
        folder: `${HOME}/code/timetable`,
        panes: [
          { tab: 'ui', title: 'ui', kind: 'claude', cwd: `${HOME}/code/timetable` },
          { tab: 'ui', title: 'tests', kind: 'shell', cwd: `${HOME}/code/timetable` }
        ]
      }
    ]
  },
  async sessionPresetRemove() {
    await tick()
  },
  async additionMcpApply({ id, agents, scope }) {
    await tick(300, 600)
    const hit = mockAdditions.find((a) => a.id === id)
    if (!hit) throw new Error('Nie znaleziono serwera MCP.')
    return agents.map((a) => `${a}: ${scope === 'user' ? '~' : '.'}/${a}.mcp.json`)
  },
  async additionCommandRun({ id }) {
    await tick()
    const hit = mockAdditions.find((a) => a.id === id)
    return {
      id: `mock-${id}`,
      kind: 'shell',
      title: hit?.name ?? 'Terminal',
      cwd: HOME,
      status: 'idle',
      startedAt: new Date().toISOString(),
      seen: true
    } as TerminalInfo
  },
  async cursorRules(projectId) {
    await tick()
    return clone(mockRulesOf(projectId))
  },
  async cursorRuleSave(projectId, input) {
    await tick()
    const list = mockRulesOf(projectId)
    const ruleSlug = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
    const ruleFile = input.file || `.cursor/rules/${ruleSlug}.mdc`
    if (!input.file && !ruleSlug) throw new Error('Podaj nazwę reguły (litery, cyfry, myślniki).')
    if (!input.file && list.some((r) => r.file === ruleFile)) throw new Error(`Reguła ${ruleSlug}.mdc już istnieje.`)
    const rule = {
      file: ruleFile,
      name: (ruleFile.split('/').pop() ?? '').replace(/\.mdc$/, ''),
      description: input.description,
      globs: input.globs,
      alwaysApply: input.alwaysApply,
      body: input.body
    }
    mockRules.set(
      projectId,
      [...list.filter((r) => r.file !== ruleFile), rule].toSorted((a, b) => a.file.localeCompare(b.file))
    )
    return clone(rule)
  },
  async cursorRuleRemove(projectId, ruleFile) {
    await tick()
    mockRules.set(
      projectId,
      mockRulesOf(projectId).filter((r) => r.file !== ruleFile)
    )
  },
  async cursorOpenProject() {
    await tick()
  },

  async ghInfo() {
    await tick()
    return {
      installed: true,
      authenticated: true,
      user: USER.name.toLowerCase().replace(/\s+/g, ''),
      remote: true,
      origin: 'https://github.com/annanowak/demo',
      install: 'https://cli.github.com'
    }
  },
  async ghRepoPublish() {
    await tick()
    return { url: 'https://github.com/annanowak/demo' }
  },
  async ghPrView(projectId) {
    await tick()
    return mockPrs.get(projectId + ':' + repoOf(projectId).status.branch) || null
  },
  async ghPrList(projectId) {
    await tick()
    const url = mockPrs.get(projectId + ':' + repoOf(projectId).status.branch)
    if (!url) return []
    const number = Number(url.split('/').pop())
    return [
      {
        number,
        title: 'Demo pull request',
        state: 'open',
        isDraft: false,
        author: USER.name.toLowerCase().replace(/\s+/g, ''),
        headRefName: repoOf(projectId).status.branch,
        baseRefName: 'develop',
        url,
        updatedAt: new Date().toISOString(),
        checks: { passing: 2, failing: 0, pending: 0, total: 2 },
        autoMerge: false
      }
    ]
  },
  async ghPrGet(projectId, number) {
    await tick()
    const list = await mockApi.ghPrList(projectId)
    const row = list.find((p) => p.number === number) || list[0]
    if (!row) throw new Error('Nie ma takiego pull requesta.')
    return {
      ...row,
      body: 'Demo description.',
      additions: 12,
      deletions: 3,
      files: [{ path: 'src/app.ts', additions: 12, deletions: 3 }],
      mergeable: 'MERGEABLE'
    }
  },
  async prArtifacts(projectId, number) {
    await tick(300, 600)
    const list = await mockApi.ghPrList(projectId)
    const base = (list.find((p) => p.number === number) || list[0])?.url.replace(/\/pull\/\d+$/, '')
    const expiresAt = new Date(Date.now() + 30 * 86_400_000).toISOString()
    const at = (id: number) => `${base}/actions/runs/7001/artifacts/${id}`
    return [
      { id: 1, name: 'app-linux-x64', size: 98_400_000, expired: false, expiresAt, workflow: 'CI', url: at(1) },
      { id: 2, name: 'playwright-report', size: 412_000, expired: false, expiresAt, workflow: 'E2E', url: at(2) },
      { id: 3, name: 'coverage', size: 8_100, expired: true, workflow: 'CI', url: at(3) }
    ]
  },
  async ghPrReview() {
    await tick()
  },
  async ghPrMerge(_projectId, _number, _method, _deleteBranch) {
    await tick(400, 800)
    return undefined
  },
  async ghPrCheckout() {
    await tick()
  },
  async ghPrAutoMerge() {
    await tick()
  },
  async ghPrRevert() {
    await tick()
    return 'https://github.com/annanowak/demo/pull/99'
  },
  async ghPrListMerged() {
    await tick()
    return []
  },
  async ghPrSetBase() {
    await tick()
  },
  async ghPrRebase() {
    await tick()
  },
  async ghPrMergeStack() {
    await tick()
  },
  async ghPrRebaseStack() {
    await tick()
  },
  async reviewGuide() {
    await tick()
    return { text: '## Demo review guide\n\n- [ ] Looks good\n', fallback: true }
  },
  async prTour() {
    await tick()
    return [
      { file: 'src/main/index.ts', line: 12, note: 'Demo: check the new guard first.', known: true },
      { note: 'Demo: run the tests after reading the diff.', known: true }
    ]
  },
  async prViews() {
    await tick()
    return {
      selected: 'open',
      views: [
        { id: 'open', name: 'Otwarte', builtin: true, state: 'open' as const },
        { id: 'merged', name: 'Ostatnio zmergowane', builtin: true, state: 'merged' as const }
      ]
    }
  },
  async prViewSelect(_projectId, id) {
    await tick()
    const snap = await mockApi.prViews('demo')
    return { ...snap, selected: id }
  },
  async prViewSave(_projectId, draft) {
    await tick()
    const snap = await mockApi.prViews('demo')
    const view = { ...draft, id: 'view-demo' }
    return { selected: view.id, views: [...snap.views, view] }
  },
  async prViewDelete() {
    await tick()
    return mockApi.prViews('demo')
  },
  async ghPrDraft() {
    await tick()
    return { title: 'Demo pull request', body: 'Demo description.' }
  },
  async prRefine(_projectId, _agent, draft) {
    await tick()
    return { title: draft.title || 'Demo pull request', body: draft.body || 'Demo description, refined.' }
  },
  async ghPrCreate(projectId, title, body, draft) {
    await tick(600, 1000)
    const key = projectId + ':' + repoOf(projectId).status.branch
    const existing = mockPrs.get(key)
    if (existing) return { url: existing, created: false }
    const url = `https://github.com/annanowak/${getProject(projectId).name}/pull/${40 + mockPrs.size + 1}`
    mockPrs.set(key, url)
    if (title) mockPrText.set(url, { title, body: body || '' })
    if (draft) mockDrafts.add(url)
    return { url, created: true }
  },
  async ghIssueList(projectId, state = 'open') {
    await tick()
    const name = getProject(projectId).name
    const all = mockIssues(name)
    if (state === 'all') return all
    const want = state === 'closed' ? 'CLOSED' : 'OPEN'
    return all.filter((i) => i.state === want)
  },
  async ghIssueView(projectId, number) {
    await tick()
    const issue = mockIssues(getProject(projectId).name).find((i) => i.number === number)
    if (!issue) throw new Error('Nie znaleziono zgłoszenia.')
    return issue
  },
  async ghIssueComment(projectId, number, body) {
    await tick()
    const issue = mockIssues(getProject(projectId).name).find((i) => i.number === number)
    if (!issue) throw new Error('Nie znaleziono zgłoszenia.')
    issue.comments = [...(issue.comments || []), { author: USER.name.toLowerCase().replace(/\s+/g, ''), body }]
  },
  async prWatchStart(opts) {
    await tick()
    const number = Number(/(\d+)\s*$/.exec(opts.ref)?.[1] || 12)
    const url = `https://github.com/annanowak/${getProject(opts.projectId).name}/pull/${number}`
    const watch = {
      id: `prw-mock-${number}`,
      projectId: opts.projectId,
      number,
      title: 'Mock pull request',
      state: 'OPEN' as const,
      url,
      quiet: 0,
      ...(opts.chatId ? { chatId: opts.chatId } : {})
    }
    mockWatches.set(watch.id, watch)
    return watch
  },
  async prWatchStop(id) {
    mockWatches.delete(id)
  },
  async prWatchList(chatId) {
    const all = [...mockWatches.values()]
    return chatId ? all.filter((w) => w.chatId === chatId) : all
  },
  async forgePrInfo(projectId) {
    const info = await mockApi.ghInfo(projectId)
    return Object.assign({}, info, { forge: 'github' as const, tool: 'gh' as const })
  },
  async forgePrView(projectId) {
    return mockApi.ghPrView(projectId)
  },
  async forgePrCreate(projectId, draft) {
    const result = await mockApi.ghPrCreate(projectId)
    if (draft && result.created) mockDrafts.add(result.url)
    return result
  },
  async forgePrCurrent(projectId) {
    const url = await mockApi.ghPrView(projectId)
    if (!url) return null
    const text = mockPrText.get(url) || { title: 'Demo pull request', body: 'Demo description.' }
    return { url, title: text.title, body: text.body, draft: mockDrafts.has(url) }
  },
  async forgePrAmend(projectId, text) {
    await tick()
    const url = await mockApi.ghPrView(projectId)
    if (url) mockPrText.set(url, { title: text.title, body: text.body })
  },
  async forgePrReady(projectId) {
    await tick()
    const url = await mockApi.ghPrView(projectId)
    if (url) mockDrafts.delete(url)
  },

  async acpRegistryList() {
    await tick()
    return [
      {
        id: 'gemini',
        name: 'Gemini CLI',
        version: '0.73.0',
        description: "Google's official CLI for Gemini",
        repository: 'https://github.com/google-gemini/gemini-cli',
        installCommandText: 'npx -- @google/gemini-cli@0.73.0 --acp',
        installCommand: 'npm install -g @google/gemini-cli@0.73.0'
      },
      {
        id: 'fast-agent',
        name: 'fast-agent',
        version: '0.10.66',
        description: 'Code and build agents with comprehensive multi-provider support',
        repository: 'https://github.com/evalstate/fast-agent',
        installCommandText: 'uvx fast-agent-acp==0.10.66 -x',
        installCommand: 'uv tool install fast-agent-acp==0.10.66'
      },
      {
        id: 'goose',
        name: 'goose',
        version: '1.63.0',
        description: 'A local, extensible, open source AI agent that automates engineering tasks',
        repository: 'https://github.com/block/goose',
        installCommandText: 'binary release archive (darwin-aarch64, linux-x86_64, windows-x86_64)'
      }
    ]
  },
  async installPlan(id) {
    await tick()
    return mockInstallPlan(id)
  },
  async installTool(id) {
    await tick(200, 400)
    const plan = mockInstallPlan(id)
    const term = await mockApi.termCreate({ kind: 'shell', cwd: HOME, title: plan.name, hidden: true })
    setTimeout(() => void mockApi.termWrite(term.id, `${plan.command}\r`), 400)
    const login = id.startsWith('login:')
    const show = (at: number, step: InstallScreen) =>
      setTimeout(() => emitLocal('install:step', { id, terminalId: term.id, step }), at)
    if (login)
      show(700, {
        line: 'Waiting for the browser',
        url: 'https://example.com/oauth/authorize?demo=1',
        ask: { kind: 'text', question: 'Paste code here if prompted', key: 'text|demo' }
      })
    else
      for (const [i, percent] of [12, 38, 64, 91].entries()) show(600 + i * 600, { line: plan.command ?? '', percent })
    if (plan.stays) return { kind: 'terminal' as const, plan, terminalId: term.id }
    setTimeout(
      () => {
        const agent = AGENTS.find((a) => a.id === id)
        if (agent)
          Object.assign(agent, {
            installed: true,
            version: agent.version || '1.0.0',
            path: `${HOME}/.local/bin/${agent.command}`
          })
        const next = mockInstallPlan(`login:${id}`)
        emitLocal('install:done', {
          id,
          terminalId: term.id,
          ok: true,
          code: 0,
          ...(agent && next.interactive ? { next: next.id } : {})
        })
      },
      login ? 20_000 : 3200
    )
    return { kind: 'terminal' as const, plan, terminalId: term.id }
  },
  async installAnswer() {
    await tick()
    return true
  },
  ...createWorktreesMockApi({
    projects: () => projects,
    trees: (project) => worktreesOf(project),
    panes: () => [...sims.values()].map((s) => s.info),
    drop: (project, path) =>
      worktrees.set(
        project.id,
        worktreesOf(project).filter((w) => w.path !== path)
      ),
    has: demoHas
  }),
  ...createResourcesMockApi({ panes: () => [...sims.values()].map((s) => s.info), has: demoHas }),
  ...createPlanMockApi(() => mockApi),
  ...createGuardMockApi(HOME, (agentGuard) => {
    settings = { ...settings, agentGuard }
    writeStored(SETTINGS_KEY, settings)
  }),
  ...createTrackerWatchMockApi(),
  deepLinkTake: async () => null,
  ...createDraftsMockApi(),
  ...createRecentMockApi(),
  ...createPoolMockApi(),
  ...createTokensMockApi(),
  ...createLimitsMockApi(),
  ...createProfilesMockApi(() => demoPlugins, HOME),
  ...createForkMockApi(HOME),
  ...createDocsMockApi(() => mockApi)
}

const mockPrs = new Map<string, string>()
const mockDrafts = new Set<string>()
const mockPrText = new Map<string, { title: string; body: string }>()
const mockIssueCache = new Map<string, ReturnType<typeof buildMockIssues>>()
function buildMockIssues(name: string) {
  const base = `https://github.com/annanowak/${name}/issues`
  return [
    {
      number: 7,
      title: 'Login fails on a stale session',
      state: 'OPEN' as const,
      url: `${base}/7`,
      author: castHandle('marta'),
      labels: ['bug'],
      body: 'The session cookie is kept after sign-out.',
      comments: [{ author: castHandle('frank'), body: 'I see this on Firefox too.', createdAt: '2026-11-28T10:00:00Z' }]
    },
    {
      number: 8,
      title: 'Document the review shortcuts',
      state: 'OPEN' as const,
      url: `${base}/8`,
      author: castHandle('marta'),
      labels: ['docs'],
      body: 'The review page shortcuts are missing from Help.',
      comments: [] as { author: string; body: string; createdAt?: string }[]
    },
    {
      number: 3,
      title: 'Old tracker label typo',
      state: 'CLOSED' as const,
      url: `${base}/3`,
      author: castHandle('frank'),
      labels: [],
      body: 'Fixed in 1.0.',
      comments: [] as { author: string; body: string; createdAt?: string }[]
    }
  ]
}
function mockIssues(name: string) {
  let list = mockIssueCache.get(name)
  if (!list) {
    list = buildMockIssues(name)
    mockIssueCache.set(name, list)
  }
  return list
}

const mockWatches = new Map<string, PrWatch>()
const mockSelectedRepo = new Map<string, string>()
function mockInstallPlan(id: string): InstallPlan {
  const login: Record<string, string> = {
    'login:claude': 'claude auth login',
    'login:codex': 'codex login',
    'login:cursor': 'cursor-agent login',
    'login:gemini': 'gemini',
    'login:grok': 'grok login',
    'login:antigravity': 'agy login',
    'login:gh': 'gh auth login --web',
    'login:glab': 'glab auth login'
  }
  if (login[id])
    return {
      id,
      name: `Logowanie: ${AGENTS.find((a) => a.id === id.slice(6))?.name ?? id.slice(6)}`,
      command: login[id],
      interactive: true,
      ...(id === 'login:gemini' ? { stays: true } : {})
    }
  const agent = AGENTS.find((a) => a.id === id)
  if (agent)
    return {
      id,
      name: agent.name,
      command: agent.install,
      requires: /^npm\b/.test(agent.install) ? 'node' : undefined,
      interactive: false,
      url: agent.docs,
      ...(login[`login:${id}`] ? { signIn: true } : {})
    }
  const other: Record<string, [string, string]> = {
    gh: ['GitHub CLI', 'brew install gh'],
    glab: ['GitLab CLI', 'brew install glab'],
    node: ['Node.js', 'brew install node'],
    docker: ['Docker Desktop', 'brew install --cask docker'],
    brew: ['Homebrew', 'install.sh'],
    python: ['Python', 'brew install python'],
    git: ['Git', 'xcode-select --install']
  }
  if (id.startsWith('acp:')) {
    const command =
      id === 'acp:fast-agent' ? 'uv tool install fast-agent-acp==0.10.66' : 'npm install -g @google/gemini-cli@0.73.0'
    return { id, name: id.slice(4), command, interactive: false }
  }
  const [name, command] = other[id] || [id, `install ${id}`]
  return { id, name, command, interactive: false }
}
const mockEnabled = new Map<string, Set<string>>([
  ['u-demo0001', new Set(['demo-web'])],
  ['t-demo0005', new Set(['demo-web'])],
  ['t-demo0006', new Set(['demo-web'])]
])
const MOCK_CHANGED = new Set(['t-demo0005', 't-demo0006'])
const mockAdditions: Addition[] = [
  {
    id: 'u-demo0001',
    kind: 'prompt',
    scope: { kind: 'agents' },
    name: inDemoLanguage('Wyjaśnij ostatni diff', 'Explain the last diff'),
    text: inDemoLanguage(
      'Wyjaśnij ostatni diff w pięciu wierszach: co się zmieniło, dlaczego i co może się zepsuć.',
      'Explain the last diff in five lines: what changed, why, and what could break.'
    ),
    origin: { type: 'created' },
    addedAt: '2026-11-09T10:00:00.000Z'
  },
  {
    id: 'u-demo0002',
    kind: 'rule',
    scope: { kind: 'agent', id: 'claude' },
    name: inDemoLanguage('Krótkie odpowiedzi', 'Short answers'),
    text: inDemoLanguage(
      'Odpowiadaj w najwyżej dziesięciu wierszach, chyba że poproszę o więcej.',
      'Answer in at most ten lines unless asked for more.'
    ),
    origin: { type: 'created' },
    addedAt: '2026-11-09T10:05:00.000Z'
  },
  {
    id: 'u-demo0003',
    kind: 'mcp',
    scope: { kind: 'tech', id: 'node' },
    name: 'docs-server',
    mcp: { transport: 'stdio', command: 'npx', args: ['-y', 'docs-mcp'], envVars: ['DOCS_TOKEN'] },
    origin: { type: 'import', detail: 'team-additions.json' },
    addedAt: '2026-11-10T08:30:00.000Z'
  },
  {
    id: 'u-demo0004',
    kind: 'command',
    scope: { kind: 'tech', id: 'node' },
    name: inDemoLanguage('Uruchom testy', 'Run the tests'),
    text: 'npm test',
    origin: { type: 'created' },
    addedAt: '2026-11-10T09:00:00.000Z'
  },
  {
    id: 't-demo0005',
    kind: 'rule',
    scope: { kind: 'projects' },
    name: 'Conventional Commits',
    text: inDemoLanguage(
      'Wiadomości commitów pisz jako Conventional Commits, po angielsku, bez stopek.',
      'Write commit messages as Conventional Commits, in English, with no trailers.'
    ),
    origin: { type: 'team' },
    addedAt: '2026-11-08T12:00:00.000Z'
  },
  {
    id: 't-demo0006',
    kind: 'skill',
    scope: { kind: 'agents' },
    name: 'accessibility-review',
    description: inDemoLanguage(
      'Przegląd dostępności zmienionych komponentów według WCAG 2.2 AA.',
      'Accessibility review of the changed components against WCAG 2.2 AA.'
    ),
    skill: { files: 3 },
    origin: { type: 'team' },
    addedAt: '2026-11-07T15:20:00.000Z'
  }
]
const mockRules = new Map<string, CursorRule[]>()
function mockRulesOf(projectId: string): CursorRule[] {
  const existing = mockRules.get(projectId)
  if (existing) return existing
  const initial: CursorRule[] = [
    {
      file: '.cursor/rules/commit-style.mdc',
      name: 'commit-style',
      description: 'Styl commitów projektu',
      globs: '',
      alwaysApply: true,
      body: '# Commity\n\n- Wiadomość po polsku, w trybie rozkazującym.\n- Bez stopek Co-Authored-By.\n'
    },
    {
      file: '.cursor/rules/react.mdc',
      name: 'react',
      description: 'Konwencje komponentów React',
      globs: 'src/**/*.tsx',
      alwaysApply: false,
      body: '# React\n\n- Komponenty funkcyjne i hooki.\n- Style przez zmienne CSS motywu.\n'
    }
  ]
  mockRules.set(projectId, initial)
  return initial
}
