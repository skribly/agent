/*
 * The two ends of a range on the review page: the folder as it is now, a commit, or the start of an agent's turn.
 *
 * An end is kept as text (`now`, `commit:<hash>`, `turn:<time it started>`), so it can be the value of a list and cross
 * the bridge to the main process. parsePoint takes only a whole object id or a whole ISO time, so nothing else reaches
 * git; a turn is looked up by its time, and its tree never leaves the main process. usableRange keeps what the person
 * chose while both ends still exist and fills a missing end: from the commit before the newest one to now. isBackwards
 * says that the first end is later than the second, so the page can say why additions look like deletions.
 */
import type { AgentId, GitCommit } from './types'

export const NOW = 'now'

export type RangePoint = { kind: 'now' } | { kind: 'commit'; hash: string } | { kind: 'turn'; at: string }

export interface ReviewRange {
  from: string
  to: string
}

export interface TurnPoint {
  at: string
  agent?: AgentId
  title?: string
}

export interface RangePoints {
  commits: Array<Pick<GitCommit, 'hash' | 'subject' | 'date'>>
  turns: TurnPoint[]
}

const HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/

export const commitPoint = (hash: string): string => `commit:${hash}`
export const turnPoint = (at: string): string => `turn:${at}`

export function parsePoint(text: unknown): RangePoint | undefined {
  if (typeof text !== 'string') return undefined
  if (text === NOW) return { kind: 'now' }
  const [, kind, id] = /^(commit|turn):(.+)$/.exec(text) ?? []
  if (kind === 'commit' && HASH.test(id)) return { kind, hash: id }
  if (kind === 'turn' && ISO.test(id)) return { kind, at: id }
  return undefined
}

const known = (points: RangePoints, text: string | undefined): boolean => {
  const point = parsePoint(text)
  if (point?.kind === 'commit') return points.commits.some((c) => c.hash === point.hash)
  if (point?.kind === 'turn') return points.turns.some((t) => t.at === point.at)
  return point !== undefined
}

export function usableRange(points: RangePoints, wanted?: ReviewRange): ReviewRange | undefined {
  const first = points.commits[1] ?? points.commits[0]
  const from = first ? commitPoint(first.hash) : points.turns[0] && turnPoint(points.turns[0].at)
  if (!from) return undefined
  return {
    from: wanted && known(points, wanted.from) ? wanted.from : from,
    to: wanted && known(points, wanted.to) ? wanted.to : NOW
  }
}

export const swapped = ({ from, to }: ReviewRange): ReviewRange => ({ from: to, to: from })

const timeOf = (points: RangePoints, text: string): number => {
  const point = parsePoint(text)
  if (point?.kind === 'turn') return Date.parse(point.at)
  if (point?.kind === 'commit') return Date.parse(points.commits.find((c) => c.hash === point.hash)?.date ?? '')
  return Infinity
}

export const isBackwards = (points: RangePoints, { from, to }: ReviewRange): boolean =>
  timeOf(points, from) > timeOf(points, to)
