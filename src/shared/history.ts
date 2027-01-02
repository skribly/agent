/*
 * Rules of the session history, shared by the main process, the renderer and the demo.
 *
 * - HISTORY_AGENTS: the agents whose session files the app lists (the layouts are written down in
 *   .docs/reference/usage-sources.md); every other agent is named as "not read".
 * - isSessionId: the one check a session id passes before it may reach a command line. Only the canonical
 *   UUID form is accepted, so a name taken from a file can never carry a shell character or an option.
 * - cleanTitle: turns the first user message of a session into one short, plain line for display inside the app.
 * - filterSessions: search by text and filter by agent and by project, newest first. Text in double quotes is a phrase
  (queryTerms) that must appear together and in order, with any run of spaces between its words; an opening quote
  without a closing one is ignored, so the words after it are searched one by one while the person is still typing.
 * - matchesScope and sessionText: the agent and project filter, and the texts a search looks in without reading a file.
 * Everything here is pure, so it is tested without Electron.
 *
 * The first message of a session is cut to one plain line; text that the agents put in front of the real first message
 * (environment blocks, command echoes) is skipped. Control characters and invisible or direction changing marks are
 * written as escapes.
 */
import type { AgentId, HistorySession } from './types'

export const HISTORY_AGENTS: readonly AgentId[] = ['claude', 'codex', 'copilot']

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isSessionId = (value: unknown): value is string => typeof value === 'string' && SESSION_ID.test(value)

export const isHistoryAgent = (value: unknown): value is AgentId =>
  typeof value === 'string' && (HISTORY_AGENTS as readonly string[]).includes(value)

export const TITLE_MAX = 140

const escapeOf = (code: number) => `\\u${code.toString(16).padStart(4, '0')}`
const range = (from: number, to: number) => `${escapeOf(from)}-${escapeOf(to)}`
const INVISIBLE = new RegExp(
  `[${range(0, 0x1f)}${range(0x7f, 0x9f)}${range(0x200b, 0x200f)}${range(0x202a, 0x202e)}${escapeOf(0x2028)}${escapeOf(0x2029)}${range(0x2066, 0x2069)}${escapeOf(0xfeff)}]`,
  'g'
)

export function cleanTitle(text: string): string {
  const line =
    text
      .split(/\r?\n/)
      .map((l) => l.replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim())
      .find(Boolean) || ''
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1).trimEnd()}…` : line
}

export const isBoilerplate = (text: string): boolean => {
  const t = text.trimStart()
  return !t || t.startsWith('<') || t.startsWith('# AGENTS.md') || t.startsWith('Caveat:')
}

export interface HistoryFilter {
  query: string
  agent: AgentId | 'all'
  project: string
}

const norm = (s: string): string => s.toLocaleLowerCase()
const squash = (s: string): string => s.replace(/\s+/g, ' ')

export function queryTerms(query: string): { words: string[]; phrases: string[] } {
  const phrases: string[] = []
  const rest = norm(query).replace(/"([^"]*)"/g, (_, inner: string) => {
    const phrase = squash(inner).trim()
    if (phrase) phrases.push(phrase)
    return ' '
  })
  return { words: rest.replace(/"/g, ' ').split(/\s+/).filter(Boolean), phrases }
}

export const matchesScope = (s: HistorySession, filter: HistoryFilter): boolean =>
  (filter.agent === 'all' || s.agent === filter.agent) && (!filter.project || s.project === filter.project)

export const sessionText = (s: HistorySession, agentName: (id: AgentId) => string): string =>
  [s.name, s.title, s.cwd, s.branch, s.projectName, agentName(s.agent), s.id].filter(Boolean).join(' ')

export function filterSessions(
  sessions: readonly HistorySession[],
  filter: HistoryFilter,
  agentName: (id: AgentId) => string = (id) => id
): HistorySession[] {
  const { words, phrases } = queryTerms(filter.query)
  return sessions
    .filter((s) => matchesScope(s, filter))
    .filter((s) => {
      if (!words.length && !phrases.length) return true
      const hay = norm(sessionText(s, agentName))
      return words.every((w) => hay.includes(w)) && phrases.every((p) => squash(hay).includes(p))
    })
    .toSorted((a, b) => b.endedAt - a.endedAt || a.key.localeCompare(b.key))
}

export const sumTokens = (s: HistorySession): number | undefined =>
  s.tokens ? s.tokens.input + s.tokens.output + s.tokens.cacheWrite + s.tokens.cacheRead : undefined
