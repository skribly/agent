/*
 * Pure parts of building a plugin from a wish (.docs/adr/0005-extension-runtime-and-review.md): the agents that can
 * build under a guard (Claude Code with the app's pre-tool hook, Codex in its workspace sandbox), the safe bounds of the
 * time limit and the cost budget, the plugin name suggested from the wish, the brief written from the versioned template
 * resources/extension-brief.md, and the clock of a running build: tick says whether the build goes on or stops because
 * the time or the budget is spent; a Claude Code build also names the sandbox its approved code runs get. Imports nothing
 * from Node or Electron.
 */
import type { AgentId } from './types'
import type { SandboxInfo } from './extension-plugins'

export const BUILD_AGENTS: AgentId[] = ['claude', 'codex']

export const LIMITS = {
  minutes: { min: 5, max: 120, default: 30 },
  budget: { min: 0.25, max: 10, default: 2 }
} as const

export const BRIEF_FILE = 'BRIEF.md'
export const BRIEF_VERSION = 2
export const NAME_PATTERN = /^[a-z][a-z0-9-]{1,49}$/

export const PERMISSION_RULES = [
  '`{ "kind": "files", "paths": ["data"], "write": true }`: read files at paths inside the plugin, and write them with `write`; the manifest, the entry, pages and language files can never lie in a writable path.',
  '`{ "kind": "network", "hosts": ["api.example.com"] }`: https requests to exactly these host names, through the broker, never following a redirect.',
  '`{ "kind": "commands", "programs": ["git"] }`: run these programs from the PATH with an argument list and no shell.'
]

export type BuildPhase = 'running' | 'finished' | 'stopped' | 'time' | 'budget' | 'failed'

export type StopReason = Exclude<BuildPhase, 'running'>

export interface BuildRequest {
  wish: string
  name: string
  agent: AgentId
  minutes: number
  budget: number
  network: boolean
  change?: boolean
}

export interface BuildState {
  id: string
  name: string
  wish: string
  agent: AgentId
  change: boolean
  network: boolean
  terminal: string
  startedAt: number
  minutes: number
  budget: number
  cost?: number
  costKnown: boolean
  phase: BuildPhase
  steps: number
  endedAt?: number
  error?: string
  sandbox?: SandboxInfo
}

const clamp = (value: number, min: number, max: number, fallback: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback

export function clampLimits(minutes: number, budget: number): { minutes: number; budget: number } {
  return {
    minutes: Math.round(clamp(minutes, LIMITS.minutes.min, LIMITS.minutes.max, LIMITS.minutes.default)),
    budget: Math.round(clamp(budget, LIMITS.budget.min, LIMITS.budget.max, LIMITS.budget.default) * 100) / 100
  }
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'i',
  'me',
  'my',
  'to',
  'of',
  'and',
  'that',
  'which',
  'with',
  'for',
  'in',
  'on',
  'want',
  'need',
  'please',
  'show',
  'shows',
  'chcę',
  'chce',
  'potrzebuję',
  'potrzebuje',
  'który',
  'która',
  'które',
  'żeby',
  'aby',
  'się',
  'do',
  'na',
  'w',
  'z',
  'i',
  'o',
  'mi',
  'mnie',
  'proszę',
  'pokaż',
  'pokazuje'
])

const PLAIN: Record<string, string> = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z' }

export function suggestName(wish: string, taken: readonly string[] = []): string {
  const words = wish
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (c) => PLAIN[c] ?? c)
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP_WORDS.has(w))
  let name = words.slice(0, 3).join('-').slice(0, 40).replace(/-+$/, '')
  if (!name) name = 'my-extension'
  else if (!/^[a-z]/.test(name)) name = `ext-${name}`
  if (!NAME_PATTERN.test(name)) name = 'my-extension'
  let candidate = name
  for (let n = 2; taken.includes(candidate); n++) candidate = `${name}-${n}`
  return candidate
}

export function checkRequest(input: BuildRequest, taken: readonly string[]): string | undefined {
  if (!input.wish.trim()) return 'Opisz, czego potrzebujesz.'
  if (input.wish.length > 8000) return 'Opis jest za długi (najwyżej 8000 znaków).'
  if (!NAME_PATTERN.test(input.name)) return 'Nazwa: od 2 do 50 małych liter, cyfr lub myślników, zaczyna się literą.'
  if (!BUILD_AGENTS.includes(input.agent)) return 'Ten agent nie ma jeszcze strażnika budowania wtyczek.'
  if (input.change && !taken.includes(input.name)) return 'Nie ma takiej wtyczki do zmiany.'
  if (!input.change && taken.includes(input.name)) return 'Wtyczka o tej nazwie już jest. Wybierz inną nazwę.'
  return undefined
}

export interface BriefValues {
  wish: string
  name: string
  folder: string
  change: boolean
  network: boolean
  sdk: string
  guide: string
  knowledge: string
  permissions: string
  api?: string
  apiRange?: string
  apiChanges?: string
}

export function renderBrief(template: string, values: BriefValues): string {
  const map: Record<string, string> = {
    version: String(BRIEF_VERSION),
    wish: values.wish.trim(),
    name: values.name,
    folder: values.folder,
    sdk: values.sdk,
    guide: values.guide,
    knowledge: values.knowledge,
    permissions: values.permissions,
    api: values.api ?? '1.0.0',
    apiRange: values.apiRange ?? '^1.0',
    apiChanges: values.apiChanges ?? '- API 1.0.0: the first version.',
    mode: values.change
      ? 'This is a change to the existing plugin in this folder. Read its files, its README and its tests first, keep what still fits the wish and change only what the wish asks for.'
      : 'The folder is new and holds only this brief. Build the plugin from nothing.',
    network: values.network
      ? 'The person allowed package installs for this build: `npm install` inside this folder may run. The app runs it itself: npm only, every dependency a plain version range from the npm registry (no git, URL, file, link, workspace or alias specs), and always without install scripts, so pick dependencies that need no build step. Keep dependencies few; the plugin itself still reaches the network only through a declared `network` permission.'
      : 'No network: package installs, downloads and web tools are refused. Write the plugin with no dependency; Node and the SDK types are enough. The plugin itself reaches the network only through a declared `network` permission, and declare one only when the wish needs it.'
  }
  return template.replace(/\{\{(\w+)\}\}/g, (all, key: string) => map[key] ?? all)
}

export function buildPrompt(): string {
  return `Read the file ${BRIEF_FILE} in this folder whole and follow it: it is your task and your rules.`
}

export type Tick = { stop?: StopReason }

export function tick(state: BuildState, now: number): Tick {
  if (state.phase !== 'running') return {}
  if (now - state.startedAt >= state.minutes * 60_000) return { stop: 'time' }
  if (state.costKnown && state.cost !== undefined && state.cost >= state.budget) return { stop: 'budget' }
  return {}
}

export const timeLeft = (state: BuildState, now: number): number =>
  Math.max(0, state.startedAt + state.minutes * 60_000 - (state.endedAt ?? now))
