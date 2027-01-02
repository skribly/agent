/*
 * Rules of the list of agents' own chats in the agent panel (AgentChats.tsx): which project a chat belongs to, what it is
 * called, and which messages of its file the open chat does not show yet. Pure, so it is tested without Electron.
 *
 * - chatLabel prefers the name the person or Claude Code gave the session over its first line.
 * - groupChats puts the chats of one project together, newest first, with the open project on top. A session in a worktree
 *   that Claude Code made (<repository>/.claude/worktrees/<name>) counts to the repository.
 * - newerMessages finds what was said in a session after the last message the open chat knows, for a session that went on
 *   in Claude Code meanwhile. The last message of the person is the anchor; without a match nothing is added, so no
 *   message shows twice. The file holds what was sent, so a goal stands before the text and a long text ends in an added
 *   ellipsis; wasSent looks past both.
 */
import { hasGoalHead } from './chat-goal'
import type { TranscriptMessage } from './history-import'
import type { HistorySession } from './types'

export interface ChatGroup {
  path: string
  name: string
  current: boolean
  sessions: HistorySession[]
}

const WORKTREE = /[\\/]\.claude[\\/]worktrees[\\/].*$/
const trimEnd = (p: string): string => p.replace(/[\\/]+$/, '')
const lastPart = (p: string): string => p.split(/[\\/]/).findLast(Boolean) || p

export const chatLabel = (s: HistorySession): string => s.name || s.title

export function groupChats(sessions: readonly HistorySession[], currentPath = ''): ChatGroup[] {
  const current = trimEnd(currentPath)
  const groups = new Map<string, ChatGroup>()
  for (const s of sessions.toSorted((a, b) => b.endedAt - a.endedAt)) {
    const path = trimEnd(s.project.replace(WORKTREE, ''))
    const group = groups.get(path) ?? {
      path,
      name: path === trimEnd(s.project) ? s.projectName : lastPart(path),
      current: Boolean(path) && path === current,
      sessions: []
    }
    group.sessions.push(s)
    groups.set(path, group)
  }
  const all = [...groups.values()]
  return [...all.filter((g) => g.current), ...all.filter((g) => !g.current)]
}

const ANCHOR_MIN = 20

const sameText = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map((text) => text.trim().replace(/…$/, ''))
  if (x === y) return true
  return Math.min(x.length, y.length) >= ANCHOR_MIN && (x.startsWith(y) || y.startsWith(x))
}

const wasSent = (sent: string, shown: string): boolean => {
  if (sameText(sent, shown)) return true
  if (!hasGoalHead(sent)) return false
  for (let at = sent.indexOf('\n\n'); at >= 0; at = sent.indexOf('\n\n', at + 1))
    if (sameText(sent.slice(at + 2), shown)) return true
  return false
}

export function newerMessages(
  shown: readonly { role: string; text: string; shell?: boolean }[],
  transcript: readonly TranscriptMessage[]
): TranscriptMessage[] {
  const last = shown.findLast((m) => m.role === 'user' && !m.shell && m.text.trim())
  if (!last) return []
  const at = transcript.findLastIndex((m) => m.role === 'user' && wasSent(m.text, last.text))
  if (at < 0) return []
  const answered = shown.slice(shown.lastIndexOf(last) + 1).some((m) => m.role === 'agent' && m.text.trim())
  if (!answered) return transcript.slice(at + 1)
  const next = transcript.findIndex((m, i) => i > at && m.role === 'user')
  return next < 0 ? [] : transcript.slice(next)
}
