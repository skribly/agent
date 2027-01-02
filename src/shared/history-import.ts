/*
 * Opens a past agent session from the session history as an in-app chat instead of a terminal pane.
 * It is used by the session history window.
 *
 * The chat keeps the session id, so the next message continues that session through the agent's own headless resume.
 * The app still reads only the head of the session file: earlier messages stay with the agent, and the chat title is
 * the agent and a short id rather than the first line, which the history shows only in its own window.
 * - With the opt-in setting historyTranscript (off by default) the chat also shows the last TRANSCRIPT_MAX user and
 *   agent messages, parsed here from the tail of the file the main process read. Tool calls, meta lines and side
 *   chains are skipped, and each message is cut at TRANSCRIPT_CHARS.
 * - transcriptLine reads one line of a session file as a message, whole; the search in messages uses it too.
 */
import type { AgentId, HistorySession } from './types'
import { isBoilerplate } from './history'

export const CHAT_RESUME_AGENTS: readonly AgentId[] = ['claude', 'codex', 'copilot']

export type HistoryTarget = 'terminal' | 'chat'

export function canOpenInChat(s: HistorySession): boolean {
  return s.exists && s.resume && Boolean(s.cwd) && CHAT_RESUME_AGENTS.includes(s.agent)
}

export function importTitle(agentName: string, id: string): string {
  return `${agentName} · ${id.slice(0, 8)}`
}

export function importNote(s: HistorySession, loaded = 0): string {
  const branch = s.branch
  if (loaded > 0)
    return branch
      ? `Wznowiona sesja z historii agenta na gałęzi ${branch}. Poniżej ostatnie wiadomości z pliku sesji: ${loaded}.`
      : `Wznowiona sesja z historii agenta. Poniżej ostatnie wiadomości z pliku sesji: ${loaded}.`
  return branch
    ? `Wznowiona sesja z historii agenta na gałęzi ${branch}. Wcześniejsze wiadomości zna agent; aplikacja ich nie wczytała.`
    : 'Wznowiona sesja z historii agenta. Wcześniejsze wiadomości zna agent; aplikacja ich nie wczytała.'
}

export function readTarget(raw: string | null): HistoryTarget {
  return raw === 'chat' ? 'chat' : 'terminal'
}

export const TRANSCRIPT_MAX = 150
export const TRANSCRIPT_CHARS = 4000

export interface TranscriptMessage {
  role: 'user' | 'agent'
  text: string
}

interface Line {
  type?: unknown
  isMeta?: unknown
  isSidechain?: unknown
  message?: { role?: unknown; content?: unknown } | null
  payload?: { type?: unknown; role?: unknown; content?: unknown } | null
  data?: { content?: unknown } | null
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const part of content) {
    const kind = part?.type
    if (kind === 'text' || kind === 'input_text' || kind === 'output_text') parts.push(str(part?.text))
  }
  return parts.filter(Boolean).join('\n')
}

function messageOf(agent: AgentId, o: Line): TranscriptMessage | undefined {
  if (agent === 'claude') {
    if (o.isMeta || o.isSidechain) return undefined
    if (o.type !== 'user' && o.type !== 'assistant') return undefined
    const text = textOf(o.message?.content)
    return text ? { role: o.type === 'user' ? 'user' : 'agent', text } : undefined
  }
  if (agent === 'codex') {
    const p = o.payload && typeof o.payload === 'object' ? o.payload : {}
    if (o.type !== 'response_item' || p.type !== 'message') return undefined
    if (p.role !== 'user' && p.role !== 'assistant') return undefined
    const text = textOf(p.content)
    return text ? { role: p.role === 'user' ? 'user' : 'agent', text } : undefined
  }
  if (agent === 'copilot') {
    if (o.type !== 'user.message' && o.type !== 'assistant.message') return undefined
    const text = str(o.data?.content)
    return text ? { role: o.type === 'user.message' ? 'user' : 'agent', text } : undefined
  }
  return undefined
}

export function transcriptLine(agent: AgentId, line: string): TranscriptMessage | undefined {
  if (!line.trim()) return undefined
  let obj: Line | null = null
  try {
    obj = JSON.parse(line) as Line | null
  } catch {
    return undefined
  }
  if (!obj || typeof obj !== 'object') return undefined
  const m = messageOf(agent, obj)
  return m && !(m.role === 'user' && isBoilerplate(m.text)) ? m : undefined
}

export function parseTranscript(agent: AgentId, lines: readonly string[], max = TRANSCRIPT_MAX): TranscriptMessage[] {
  const out: TranscriptMessage[] = []
  for (const line of lines) {
    const m = transcriptLine(agent, line)
    if (!m) continue
    out.push(m.text.length > TRANSCRIPT_CHARS ? { ...m, text: `${m.text.slice(0, TRANSCRIPT_CHARS)}…` } : m)
  }
  return out.slice(-Math.max(0, max))
}
