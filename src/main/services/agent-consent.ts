/*
 * Whether the agent of a pane asks a person before it acts, so that a message somebody else wrote may reach it without a
 * click (tracker-replies.ts). The answer is yes only on evidence, and no whenever the app cannot tell.
 *
 * - The evidence is the permission mode the agent itself wrote last to its session file: `permissionMode` of Claude Code,
 *   and `approval_policy`, `sandbox_policy` and `approvals_reviewer` of the last turn of Codex. Only these fields are
 *   read. A mode that approves edits or commands by itself, and a mode the app does not know, is a no.
 * - The mode can be changed after that. Claude Code shows every such mode at the bottom of the screen, and a Shift+Tab
 *   newer than the record is a no. Codex shows nothing, so there every key newer than the record is a no.
 * - Other agents leave no record the app knows, so for them the answer is always no.
 */
import fs from 'node:fs'
import type { AgentId } from '@shared/types'
import { sessionFile } from './native-sessions'

export interface ConsentEvidence {
  agent?: AgentId
  session?: string
  cwd: string
  screen: string[]
  typedAt: number
  modeAt: number
}

interface Recorded {
  asks: boolean
  at: number
}

type Entry = Record<string, unknown>

const CHUNK = 1024 * 1024
const MAX_READ = 16 * CHUNK
const NEW_LINE = 10
const CLAUDE_ASKS: ReadonlySet<unknown> = new Set(['default', 'plan'])
const CODEX_ASKS: ReadonlySet<unknown> = new Set(['untrusted', 'on-request'])
const CODEX_SANDBOXES: ReadonlySet<unknown> = new Set(['read-only', 'workspace-write'])
const BY_ITSELF = /\b(?:bypass permissions|accept edits|auto mode)\b/iu

const timeOf = (entry: Entry): number => Date.parse(String(entry.timestamp)) || 0

function claudeMode(entry: Entry): Recorded | undefined {
  if (typeof entry.permissionMode !== 'string') return undefined
  return { asks: CLAUDE_ASKS.has(entry.permissionMode), at: timeOf(entry) }
}

function codexMode(entry: Entry): Recorded | undefined {
  if (entry.type !== 'turn_context') return undefined
  const { approval_policy, approvals_reviewer, sandbox_policy } = (entry.payload ?? {}) as Entry
  const asks =
    CODEX_ASKS.has(approval_policy) &&
    CODEX_SANDBOXES.has((sandbox_policy as Entry | undefined)?.type) &&
    (approvals_reviewer === undefined || approvals_reviewer === 'user')
  return { asks, at: timeOf(entry) }
}

function parsed(line: Buffer, word: string, read: (entry: Entry) => Recorded | undefined): Recorded | undefined {
  if (!line.includes(word)) return undefined
  try {
    const entry = JSON.parse(line.toString('utf8')) as Entry | null
    return entry && typeof entry === 'object' ? read(entry) : undefined
  } catch {
    return undefined
  }
}

function lastRecorded(file: string, word: string, read: (entry: Entry) => Recorded | undefined): Recorded | undefined {
  const fd = fs.openSync(file, 'r')
  try {
    let start = fs.fstatSync(fd).size
    const stop = Math.max(0, start - MAX_READ)
    let tail: Buffer = Buffer.alloc(0)
    while (start > stop) {
      const from = Math.max(stop, start - CHUNK)
      const chunk = Buffer.alloc(start - from)
      fs.readSync(fd, chunk, 0, chunk.length, from)
      start = from
      tail = Buffer.concat([chunk, tail])
      let end = tail.length
      let cut = tail.lastIndexOf(NEW_LINE)
      while (cut >= 0) {
        const found = parsed(tail.subarray(cut + 1, end), word, read)
        if (found) return found
        end = cut
        cut = cut > 0 ? tail.lastIndexOf(NEW_LINE, cut - 1) : -1
      }
      tail = tail.subarray(0, end)
    }
    return start === 0 ? parsed(tail, word, read) : undefined
  } finally {
    fs.closeSync(fd)
  }
}

export function asksForConsent({ agent, session, cwd, screen, typedAt, modeAt }: ConsentEvidence): boolean {
  if ((agent !== 'claude' && agent !== 'codex') || !session) return false
  try {
    const file = sessionFile(agent, cwd, session)
    if (!file) return false
    if (agent === 'codex') {
      const last = lastRecorded(file, 'turn_context', codexMode)
      return Boolean(last?.asks) && (last?.at ?? 0) >= typedAt
    }
    const last = lastRecorded(file, 'permissionMode', claudeMode)
    return Boolean(last?.asks) && (last?.at ?? 0) >= modeAt && !screen.some((line) => BY_ITSELF.test(line))
  } catch {
    return false
  }
}
