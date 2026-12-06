/*
 * Opens a past agent session from the session history as an in-app chat instead of a terminal pane.
 * It is used by the session history window.
 *
 * The chat keeps the session id, so the next message continues that session through the agent's own headless resume.
 * The app still reads only the head of the session file: earlier messages stay with the agent, and the chat title is
 * the agent and a short id rather than the first line, which the history shows only in its own window.
 */
import type { AgentId, HistorySession } from './types'

export const CHAT_RESUME_AGENTS: readonly AgentId[] = ['claude', 'codex', 'copilot']

export type HistoryTarget = 'terminal' | 'chat'

export function canOpenInChat(s: HistorySession): boolean {
  return s.exists && s.resume && Boolean(s.cwd) && CHAT_RESUME_AGENTS.includes(s.agent)
}

export function importTitle(agentName: string, id: string): string {
  return `${agentName} · ${id.slice(0, 8)}`
}

export function importNote(s: HistorySession): string {
  const branch = s.branch ? ` (${s.branch})` : ''
  return `Wznowiona sesja z historii agenta${branch}. Wcześniejsze wiadomości zna agent; aplikacja ich nie wczytała.`
}

export function readTarget(raw: string | null): HistoryTarget {
  return raw === 'chat' ? 'chat' : 'terminal'
}
