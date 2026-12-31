/*
 * Reads what the agents did for the Agent work view: every session of one local day, and one whole session.
 *
 * - Runs only when the person opens the view, picks another day, presses refresh or opens a session. Read only: nothing
 *   is written, logged or sent, and what was read stays in memory while the app runs, at most FACTS_KEPT files.
 * - The sessions are those of the session history (session-history.ts), so an agent without consent and an archived
 *   session stay out. A file is read from its end, at most FILE_BYTES of it, and one day reads at most TOTAL_BYTES in
 *   TIME_MS, newest sessions first; the result says how many sessions were left out. A new question stops the one
 *   before it.
 * - The sub agents of a Claude Code session have files of their own beside it, and they count too.
 * - The commits come from the reflog of the session's folder, the tokens from the usage reader (usage.ts), which
 *   covers the last 14 days.
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  commitsNear,
  commitsOf,
  dayRange,
  joinFacts,
  onDay,
  sessionOf,
  WorkReader,
  type CommitEvent,
  type WorkDay,
  type WorkDetail,
  type WorkFacts,
  type WorkSpan
} from '@shared/session-work'
import { isHistoryAgent, isSessionId } from '@shared/history'
import { consentState, usageRootsFor } from '@shared/history-consent'
import type { AgentId, HistorySession, UsageRow } from '@shared/types'
import { run } from '../env'
import { eachSequential, untilSequential } from '../sequential'
import { currentPrices } from './cost'
import { getHistoryConsent } from './history-consent'
import { FILE_BYTES, LINE_BYTES, linesOf } from './history-search'
import { historyEntry, historyFile, historyList } from './session-history'
import { withoutArchived } from './session-archive'
import { usageSessionRows } from './usage'

export const TOTAL_BYTES = 512 * 1024 * 1024
export const TIME_MS = 20_000
export const FACTS_KEPT = 60
const SIDE_FILES = 200
const REFLOG_ENTRIES = 3000

interface Kept {
  size: number
  mtimeMs: number
  facts: WorkFacts
}

const kept = new Map<string, Kept>()

async function sideFiles(agent: AgentId, file: string): Promise<string[]> {
  if (agent !== 'claude') return []
  const dir = path.join(file.replace(/\.jsonl$/, ''), 'subagents')
  const names = await fs.promises.readdir(dir).catch(() => [] as string[])
  return names
    .filter((name) => name.endsWith('.jsonl'))
    .slice(0, SIDE_FILES)
    .map((name) => path.join(dir, name))
}

async function factsOf(
  agent: AgentId,
  file: string,
  cwd: string,
  side: boolean,
  signal?: AbortSignal
): Promise<WorkFacts> {
  const { size, mtimeMs } = await fs.promises.stat(file)
  const had = kept.get(file)
  if (had && had.size === size && had.mtimeMs === mtimeMs) return had.facts
  const reader = new WorkReader(agent, cwd, side)
  for await (const line of linesOf(file, Math.max(0, size - FILE_BYTES), LINE_BYTES, signal)) reader.add(line)
  const facts = reader.facts()
  kept.delete(file)
  kept.set(file, { size, mtimeMs, facts })
  for (const oldest of kept.keys()) {
    if (kept.size <= FACTS_KEPT) break
    kept.delete(oldest)
  }
  return facts
}

export async function readSession(
  session: Pick<HistorySession, 'agent' | 'cwd'>,
  file: string,
  signal?: AbortSignal
): Promise<WorkFacts> {
  const main = await factsOf(session.agent, file, session.cwd, false, signal)
  const sides: WorkFacts[] = []
  await eachSequential(await sideFiles(session.agent, file), async (side) => {
    const facts = await factsOf(session.agent, side, session.cwd, true, signal).catch(() => undefined)
    if (facts) sides.push(facts)
  })
  return joinFacts(main, sides)
}

export async function commitsIn(cwd: string): Promise<CommitEvent[]> {
  if (!cwd || !fs.existsSync(cwd)) return []
  const args = ['log', '-g', '-n', String(REFLOG_ENTRIES), '--date=unix', '--format=%H%x00%gd%x00%gs', 'HEAD', '--']
  const r = await run('git', args, { cwd })
  return r.code === 0 ? commitsOf(r.stdout) : []
}

export function withCommits(facts: WorkFacts, commits: readonly CommitEvent[]): WorkFacts {
  const near = commitsNear(commits, facts.spans)
  return near.length ? { ...facts, events: [...facts.events, ...near].toSorted((a, b) => a.at - b.at) } : facts
}

const usageKey = (agent: AgentId, file: string): string =>
  `${agent}\u0000${agent === 'copilot' ? path.basename(path.dirname(file)) : path.basename(file, '.jsonl')}`

const usageOf = (range?: WorkSpan): Promise<Map<string, UsageRow[]>> =>
  usageSessionRows({ ...usageRootsFor(getHistoryConsent()), prices: currentPrices() }, range).catch(
    () => new Map<string, UsageRow[]>()
  )

const bytesOf = (file: string): Promise<number> =>
  fs.promises.stat(file).then(
    (st) => Math.min(st.size, FILE_BYTES),
    () => 0
  )

let reading: AbortController | undefined

export async function workDay(day: string): Promise<WorkDay> {
  const range = typeof day === 'string' ? dayRange(day) : undefined
  if (!range) throw new Error('Niepoprawna data.')
  reading?.abort()
  const { signal } = (reading = new AbortController())
  const history = await historyList()
  const wanted = withoutArchived(history.sessions).filter((s) => s.startedAt < range[1] && s.endedAt >= range[0])
  const usage = await usageOf(range)
  const commits = new Map<string, Promise<CommitEvent[]>>()
  const until = performance.now() + TIME_MS
  const out: WorkDay = { day, sessions: [], unread: 0, withheld: history.withheld ?? [] }
  let budget = TOTAL_BYTES
  let read = 0
  await untilSequential(wanted, async (session) => {
    if (signal.aborted || performance.now() > until) return true
    const file = historyFile(session.key)
    const bytes = file ? await bytesOf(file) : 0
    if (bytes > budget) return true
    budget -= bytes
    read++
    const facts = file ? await readSession(session, file, signal).catch(() => undefined) : undefined
    if (!facts || !file) return signal.aborted
    if (!commits.has(session.cwd)) commits.set(session.cwd, commitsIn(session.cwd))
    const inDay = onDay(withCommits(facts, (await commits.get(session.cwd)) ?? []), range)
    if (inDay) out.sessions.push(sessionOf(session, inDay, usage.get(usageKey(session.agent, file)) ?? [], range))
    return false
  })
  return { ...out, unread: wanted.length - read }
}

export async function workSession(agent: AgentId, id: string): Promise<WorkDetail> {
  if (!isHistoryAgent(agent) || !isSessionId(id)) throw new Error('To nie jest sesja z listy.')
  if (consentState(getHistoryConsent(), agent) !== 'allowed')
    throw new Error('Nie masz zgody na czytanie historii tego agenta. Zmień to w Ustawieniach → Prywatność i sieć.')
  const { session, file } = await historyEntry(agent, id)
  if (!withoutArchived([session]).length) throw new Error('Tej sesji nie ma już na liście. Odśwież listę.')
  const { size, mtimeMs } = await fs.promises.stat(file)
  const facts = withCommits(await readSession(session, file), await commitsIn(session.cwd))
  const usage = await usageOf()
  return {
    session: sessionOf({ ...session, endedAt: mtimeMs }, facts, usage.get(usageKey(agent, file)) ?? []),
    events: facts.events,
    answer: facts.answer,
    cut: size > FILE_BYTES
  }
}
