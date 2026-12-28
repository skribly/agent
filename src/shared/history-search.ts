/*
 * Rules of the search in the message text of the session history, shared by the main process, the renderer and the demo.
 *
 * - searchTerms: the words and phrases of a query (queryTerms), read up to SEARCH_QUERY_MAX characters. A query whose
 *   longest term is shorter than SEARCH_MIN characters finds nothing, because it would match nearly every session.
 * - MessageHits collects, for one session, which terms its messages hold and keeps the message that holds the most.
 * - snippetOf cuts one plain line around the first term it finds. Keys and tokens are masked in the message before the
 *   cut, so a key split by the cut is never shown; control characters become spaces and direction marks are dropped.
 * - messageOnly: the sessions that match only because of their messages. A term may be found in the title, the folder,
 *   the branch, the agent or the messages, so every word still has to match. These sessions come after the ones that
 *   filterSessions finds, so results that arrive later never move the marked row.
 * Everything here is pure, so it is tested without Electron.
 */
import { clipUnits } from './clip'
import { matchesScope, queryTerms, sessionText, type HistoryFilter } from './history'
import type { TranscriptMessage } from './history-import'
import { hideKeys } from './secret-text'
import type { AgentId, HistoryMatch, HistorySession } from './types'

export const SEARCH_MIN = 2
export const SEARCH_QUERY_MAX = 500
const BEFORE = 60
const SNIPPET = 200
const MASK_REACH = 100_000

const plain = (s: string): string =>
  s.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/[\p{Cc}\s]+/gu, ' ')
const fold = (s: string): string => s.toLocaleLowerCase().replace(/\s+/g, ' ')

export function searchTerms(query: unknown): string[] {
  if (typeof query !== 'string') return []
  const { words, phrases } = queryTerms(query.slice(0, SEARCH_QUERY_MAX))
  const terms = [...new Set([...phrases, ...words])]
  return terms.some((t) => t.length >= SEARCH_MIN) ? terms : []
}

export class MessageHits {
  readonly found = new Set<string>()
  private best?: { message: TranscriptMessage; terms: string[] }

  constructor(private readonly terms: readonly string[]) {}

  get complete(): boolean {
    return this.found.size === this.terms.length
  }

  add(message: TranscriptMessage): void {
    const text = fold(message.text)
    const terms = this.terms.filter((t) => text.includes(t))
    for (const term of terms) this.found.add(term)
    if (terms.length > (this.best?.terms.length ?? 0)) this.best = { message, terms }
  }

  match(key: string): HistoryMatch | undefined {
    if (!this.best) return undefined
    const { message, terms } = this.best
    return { key, terms: [...this.found], role: message.role, ...snippetOf(message.text, terms) }
  }
}

const literal = (term: string): RegExp =>
  new RegExp(term.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replace(/ /g, '\\s+'), 'iu')

function locate(text: string, terms: readonly string[]): { at: number; length: number } {
  for (const term of terms.toSorted((a, b) => b.length - a.length)) {
    const hit = literal(term).exec(text)
    if (hit) return { at: hit.index, length: hit[0].length }
  }
  return { at: 0, length: 0 }
}

export function snippetOf(message: string, terms: readonly string[]): Pick<HistoryMatch, 'before' | 'hit' | 'after'> {
  const near = message.length > MASK_REACH ? locate(message, terms).at : 0
  const text = plain(hideKeys(message.slice(Math.max(0, near - MASK_REACH), near + MASK_REACH))).trim()
  const { at, length } = locate(text, terms)
  let from = Math.max(0, at - BEFORE)
  const low = text.charCodeAt(from)
  if (from > 0 && low >= 0xdc00 && low <= 0xdfff) from++
  const end = at + length
  const after = clipUnits(text.slice(end), Math.max(0, SNIPPET - (end - from)))
  return {
    before: (from > 0 ? '…' : '') + text.slice(from, at),
    hit: text.slice(at, end),
    after: after + (end + after.length < text.length ? '…' : '')
  }
}

export function messageOnly(
  sessions: readonly HistorySession[],
  filter: HistoryFilter,
  matches: ReadonlyMap<string, HistoryMatch>,
  agentName: (id: AgentId) => string = (id) => id
): HistorySession[] {
  const terms = searchTerms(filter.query)
  if (!terms.length) return []
  return sessions
    .filter((s) => {
      const match = matches.get(s.key)
      if (!match || !matchesScope(s, filter)) return false
      const text = fold(sessionText(s, agentName))
      const missing = terms.filter((t) => !text.includes(t))
      return missing.length > 0 && missing.every((t) => match.terms.includes(t))
    })
    .toSorted((a, b) => b.endedAt - a.endedAt || a.key.localeCompare(b.key))
}
