/*
 * The fork path of "Extend the Agent" (.docs/adr/0005-extension-runtime-and-review.md, "Fork path"): the shapes and
 * pure rules shared by the main process, the view and the demo. A fork is a git worktree of the Agent's own source on
 * the branch `fork/<name>`, built with the source's own scripts and started as a separate development build with its
 * own data folder, so it never replaces or touches the installed app. A source counts as the Agent's when its
 * package is `skribly-agent`; a worktree can be started only when it carries FORK_MARKER, the module through which
 * the development build switches off what would reach the installed app (the link handler, the local API file and
 * the `skribly` command). The text of a pull request draft is made from the fork's commits; the draft itself is
 * opened only when the person asks for it, never by the app on its own.
 */

export const FORK_UPSTREAM = 'skribly/agent'
export const FORK_UPSTREAM_URL = 'https://github.com/skribly/agent.git'
export const FORK_BASE_BRANCH = 'develop'
export const FORK_PACKAGE = 'skribly-agent'
export const FORK_MARKER = 'src/main/fork-build.ts'
export const FORK_BRANCH_PREFIX = 'fork/'
export const FORK_ENV = 'SKRIBLY_FORK_BUILD'
export const FORK_LOG_LINES = 200

export type ForkPhase = 'new' | 'building' | 'built' | 'failed' | 'running'

export type ForkBusy = 'build' | 'start' | 'stop' | 'pr' | 'remove'

export interface ForkSource {
  path: string
  cloned: boolean
}

export interface ForkInfo {
  name: string
  branch: string
  path: string
  baseRef: string
  createdAt: string
  phase: ForkPhase
  busy?: ForkBusy
  missing: boolean
  builtAt?: string
  builtHead?: string
  head?: string
  ahead: number
  dirty: boolean
  pr?: string
  exitCode?: number | null
  error?: string
  log: string[]
}

export interface ForkState {
  source?: ForkSource
  forks: ForkInfo[]
  running?: string
}

export interface ForkPrDraft {
  name: string
  title: string
  body: string
  branch: string
  base: string
  upstream: string
  commits: string[]
  dirty: boolean
}

export interface ForkPrResult {
  url: string
  head: string
  created: boolean
}

export function forkNameProblem(name: string): string | undefined {
  if (!/^[a-z][a-z0-9-]{1,39}$/.test(name))
    return 'Nazwa zmiany: od 2 do 40 małych liter, cyfr lub myślników, zaczyna się od litery.'
  if (name.endsWith('-') || name.includes('--'))
    return 'Nazwa zmiany nie może kończyć się myślnikiem ani mieć dwóch z rzędu.'
  return undefined
}

export const forkBranch = (name: string): string => `${FORK_BRANCH_PREFIX}${name}`

export function forkPrText(name: string, subjects: readonly string[]): { title: string; body: string } {
  const list = subjects.map((s) => s.trim()).filter(Boolean)
  const title = list[0] ?? name
  const body = [
    ...(list.length > 1 ? ['## Commits', '', ...list.map((s) => `- ${s}`), ''] : []),
    `Made on the branch \`${forkBranch(name)}\` through the fork path of Skribly Agent, built and tried as a separate development build.`
  ].join('\n')
  return { title: title.slice(0, 200), body }
}

export function keepTail(lines: string[], text: string, max = FORK_LOG_LINES): string[] {
  const next = [...lines, ...text.split(/\r?\n/).filter((line) => line.trim())]
  return next.length > max ? next.slice(next.length - max) : next
}

export function ownerOfFork(output: string, login: string, repo: string): string {
  for (const word of output.split(/\s+/)) {
    const match = /^([A-Za-z0-9][\w-]*)\/([\w.-]+?)(?:\.git)?$/.exec(word.replace(/^https:\/\/github\.com\//, ''))
    if (match && match[1].toLowerCase() === login.toLowerCase()) return `${match[1]}/${match[2]}`
  }
  return `${login}/${repo}`
}
