/*
 * The ledger of terminals started from a task: which task, project and agent each one belongs to, and the id of the
 * agent's own session once it is found. The Recent work card links the agent's history to tasks with it. It holds
 * names and ids only, never any text of a conversation, lives in the app's data folder and keeps the newest 400.
 */
import type { AgentId } from '@shared/types'
import type { LedgerEntry } from '@shared/recent-work'
import { readJson, writeJson } from '../store'

const MAX_ENTRIES = 400
const FILE = 'task-sessions'

export const readLedger = (): LedgerEntry[] => {
  const list = readJson<LedgerEntry[]>(FILE, [])
  return Array.isArray(list)
    ? list.filter((e) => e && typeof e.terminalId === 'string' && typeof e.taskKey === 'string')
    : []
}

export function noteTaskSession(entry: {
  terminalId: string
  taskKey: string
  projectId: string
  agent: AgentId
  startedAt: number
  sessionId?: string
  model?: string
  effort?: string
}): void {
  try {
    const list = readLedger()
    const at = list.findIndex((e) => e.terminalId === entry.terminalId)
    const given = Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined))
    if (at >= 0) list[at] = { ...list[at], ...given }
    else list.push(entry)
    writeJson(FILE, list.slice(-MAX_ENTRIES))
  } catch {}
}
