/*
 * What the parts of the Agent work view share: the state of a session now (an open pane or chat first, then what its
 * file says), the sums of a day, the day before and after, working time in words, the words of an event for the text
 * filter, the project a changed file belongs to, and the summary of a day as Markdown.
 */
import { useCallback, useMemo } from 'react'
import {
  dayRange,
  relativePath,
  workState,
  type WorkEvent,
  type WorkSession,
  type WorkState
} from '@shared/session-work'
import type { TerminalStatus, UsageRow } from '@shared/types'
import { addUsage, localDay } from '@shared/usage'
import { tr } from '../../i18n/current'
import { count, plural } from '../../lib/format'
import { useApp } from '../../store/app'
import { useChats } from '../../store/chats'
import { AGENT_NAMES } from '../ui'

const STATE_LABEL: Record<WorkState, string> = {
  waiting: 'czeka',
  running: 'pracuje',
  failed: 'błąd',
  stopped: 'przerwana',
  finished: 'zakończona'
}
export const stateLabel = (state: WorkState): string => tr(STATE_LABEL[state])
export const STATE_BADGE: Record<WorkState, string> = {
  waiting: 'warn',
  running: 'info',
  failed: 'danger',
  stopped: '',
  finished: 'ok'
}

export type LiveState = (session: Pick<WorkSession, 'id' | 'end'>) => WorkState

export function useLiveStates(): LiveState {
  const terminals = useApp((s) => s.terminals)
  const chats = useChats((s) => s.chats)
  const running = useMemo(() => {
    const out = new Map<string, TerminalStatus>()
    for (const chat of chats) if (chat.sessionId && chat.busy) out.set(chat.sessionId, 'working')
    for (const t of terminals) if (t.agentSession) out.set(t.agentSession, t.status)
    return out
  }, [terminals, chats])
  return useCallback((session) => workState(session.end, running.get(session.id)), [running])
}

export function shiftDay(day: string, by: number): string {
  const start = new Date(dayRange(day)?.[0] ?? Date.now())
  return localDay(new Date(start.getFullYear(), start.getMonth(), start.getDate() + by).getTime())
}

export function workTime(ms: number): string {
  const minutes = Math.round(ms / 60_000)
  if (minutes < 1) return tr('poniżej minuty')
  if (minutes < 60) return tr('{0} min').replace('{0}', count(minutes))
  const text = tr('{0} godz. {1} min').replace('{0}', count(Math.floor(minutes / 60)))
  return text.replace('{1}', count(minutes % 60))
}

export const eventText = (event: WorkEvent): string => {
  if (event.kind === 'prompt') return event.text
  if (event.kind === 'file') return event.path
  if (event.kind === 'commit') return `${event.hash} ${event.subject}`
  return `${event.tool} ${event.detail}`
}

export function fileInProject(
  cwd: string,
  file: string,
  projects: ReadonlyArray<{ id: string; path: string }>
): { projectId: string; path: string } | undefined {
  const absolute = /^([A-Za-z]:)?\//.test(file) ? file : `${cwd.replace(/\\/g, '/').replace(/\/+$/, '')}/${file}`
  if (absolute.split('/').includes('..')) return undefined
  const inside = projects
    .map((p) => ({ projectId: p.id, path: relativePath(absolute, p.path) }))
    .filter((p) => p.path !== absolute)
  return inside.toSorted((a, b) => a.path.length - b.path.length)[0]
}

export interface DayTotals {
  prompts: number
  files: number
  commits: number
  activeMs: number
  usage: UsageRow[]
}

export function joinUsage(rows: readonly UsageRow[]): UsageRow[] {
  const out = new Map<string, UsageRow>()
  for (const row of rows) {
    const key = `${row.agent} ${row.model}`
    const had = out.get(key)
    if (had) addUsage(had, row)
    else out.set(key, { ...row, ...(row.long ? { long: { ...row.long } } : {}) })
  }
  return [...out.values()]
}

export function dayTotals(sessions: readonly WorkSession[]): DayTotals {
  const files = new Set(sessions.flatMap((s) => s.files.map((file) => `${s.cwd}\0${file}`)))
  const sum = (of: (s: WorkSession) => number): number => sessions.reduce((total, s) => total + of(s), 0)
  return {
    prompts: sum((s) => s.prompts),
    files: files.size,
    commits: sum((s) => s.commits),
    activeMs: sum((s) => s.activeMs),
    usage: joinUsage(sessions.flatMap((s) => s.usage))
  }
}

const markdownLine = (s: WorkSession): string => {
  const parts = [
    AGENT_NAMES[s.agent] ?? s.agent,
    s.activeMs > 0 ? workTime(s.activeMs) : '',
    s.files.length ? plural(s.files.length, 'plik', 'pliki', 'plików') : '',
    s.commits ? plural(s.commits, 'commit', 'commity', 'commitów') : ''
  ].filter(Boolean)
  const project = s.projectName ? `${s.projectName}: ` : ''
  return `- ${project}${s.title || tr('Bez pierwszej linii w pliku agenta')} (${parts.join(', ')})`
}

export function dayMarkdown(
  title: string,
  groups: ReadonlyArray<{ state: WorkState; sessions: readonly WorkSession[] }>,
  names: Record<WorkState, string>
): string {
  const parts = groups.map((g) => [`## ${tr(names[g.state])}`, '', ...g.sessions.map(markdownLine)].join('\n'))
  return `${[`# ${title}`, ...parts].join('\n\n')}\n`
}
