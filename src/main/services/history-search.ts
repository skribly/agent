/*
 * Reads the session files of the history for words in their messages (Claude Code, Codex, Copilot CLI).
 *
 * - Runs only when the person searches in messages in the session history window, and only over the files it is given:
 *   the listed sessions of agents whose history consent holds (session-history.ts). Read only: there is no index and
 *   nothing is stored, logged or sent.
 * - Bounded: at most FILE_BYTES from the end of one file, TOTAL_BYTES and TIME_MS in one search, newest sessions first;
 *   the result says how many sessions were searched. A line longer than LINE_BYTES (an embedded image) is skipped.
 * - The files are read as streams, so the main process stays free between the chunks, and an abort stops the search.
 * - A line is parsed only when its raw text can hold a term that is still missing: each word of the term as JSON writes
 *   it, or an escaped character that could stand for a letter. Only messages of the person and the agent count
 *   (transcriptLine): tool calls and their output, meta lines and sub agents do not.
 */
import fs from 'node:fs'
import { MessageHits } from '@shared/history-search'
import { transcriptLine } from '@shared/history-import'
import type { AgentId, HistoryMatch, HistorySearchResult } from '@shared/types'
import { untilSequential } from '../sequential'

export const FILE_BYTES = 64 * 1024 * 1024
export const TOTAL_BYTES = 1024 * 1024 * 1024
export const TIME_MS = 20_000
export const LINE_BYTES = 4 * 1024 * 1024
const CHUNK_BYTES = 512 * 1024
const NEWLINE = 0x0a
const ESCAPED = /\\[u/]/

export interface SearchFile {
  key: string
  agent: AgentId
  file: string
}

export interface SearchLimits {
  fileBytes?: number
  totalBytes?: number
  lineBytes?: number
  timeMs?: number
  signal?: AbortSignal
}

const rawWords = (term: string): string[] => term.split(' ').map((w) => JSON.stringify(w).slice(1, -1))

export async function* linesOf(
  file: string,
  start: number,
  lineBytes: number,
  signal?: AbortSignal
): AsyncGenerator<string> {
  let parts: Buffer[] = []
  let size = 0
  let skip = start > 0
  const stream = fs.createReadStream(file, { start, highWaterMark: CHUNK_BYTES, signal })
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    let from = 0
    for (let at = chunk.indexOf(NEWLINE); at >= 0; at = chunk.indexOf(NEWLINE, from)) {
      const part = chunk.subarray(from, at)
      if (!skip && size + part.length <= lineBytes) yield Buffer.concat([...parts, part]).toString('utf8')
      parts = []
      size = 0
      skip = false
      from = at + 1
    }
    const rest = chunk.subarray(from)
    if (skip || size + rest.length > lineBytes) {
      skip = true
      parts = []
      size = 0
    } else if (rest.length) {
      parts.push(rest)
      size += rest.length
    }
  }
  if (!skip && size) yield Buffer.concat(parts).toString('utf8')
}

async function searchFile(
  target: SearchFile,
  terms: readonly string[],
  start: number,
  lineBytes: number,
  late: () => boolean,
  signal?: AbortSignal
): Promise<HistoryMatch | undefined> {
  const hits = new MessageHits(terms)
  const raw = terms.map((term) => ({ term, words: rawWords(term) }))
  for await (const line of linesOf(target.file, start, lineBytes, signal)) {
    const low = line.toLocaleLowerCase()
    const wanted =
      ESCAPED.test(line) || raw.some((r) => !hits.found.has(r.term) && r.words.every((w) => low.includes(w)))
    const message = wanted ? transcriptLine(target.agent, line) : undefined
    if (message) hits.add(message)
    if (hits.complete || late()) break
  }
  return hits.match(target.key)
}

export async function searchFiles(
  targets: readonly SearchFile[],
  terms: readonly string[],
  limits: SearchLimits = {}
): Promise<HistorySearchResult> {
  const { fileBytes = FILE_BYTES, lineBytes = LINE_BYTES, timeMs = TIME_MS, signal } = limits
  const until = performance.now() + timeMs
  const late = (): boolean => performance.now() > until
  const matches: HistoryMatch[] = []
  let searched = 0
  let budget = limits.totalBytes ?? TOTAL_BYTES
  if (terms.length)
    await untilSequential(targets, async (target) => {
      if (signal?.aborted || late()) return true
      try {
        const { size } = await fs.promises.stat(target.file)
        const bytes = Math.min(size, fileBytes)
        if (bytes > budget) return true
        budget -= bytes
        const match = await searchFile(target, terms, size - bytes, lineBytes, late, signal)
        if (match) matches.push(match)
      } catch {}
      if (signal?.aborted || late()) return true
      searched++
      return false
    })
  return { matches, searched, total: targets.length }
}
