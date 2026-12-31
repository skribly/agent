/*
 * Which agents are in a turn right now, for the question that stops them all: the panes that work, in a terminal or
 * over ACP, and the chats with a running answer. An agent that waits for the person's decision does nothing until it
 * gets one, so it is not on the list, and neither is a plain shell. The numbers in the status bar count the same way.
 */
import { isAgentPane } from '@shared/harness'
import type { SessionKind, TerminalInfo } from '@shared/types'
import type { Chat } from '../store/chats'

export interface WorkingAgent {
  id: string
  agent: SessionKind
  title: string
  cwd: string
  folder: string
  queued: number
}

const folderOf = (cwd: string): string => cwd.split(/[\\/]/).findLast(Boolean) ?? cwd

export function workingAgents(terminals: readonly TerminalInfo[], chats: readonly Chat[]): WorkingAgent[] {
  const panes = terminals
    .filter((pane) => isAgentPane(pane) && pane.status === 'working')
    .map((pane) => ({
      id: pane.id,
      agent: pane.agent ?? pane.kind,
      title: pane.name ? `@${pane.name}` : pane.title,
      cwd: pane.cwd,
      folder: folderOf(pane.cwd),
      queued: 0
    }))
  const talks = chats
    .filter((chat) => chat.busy)
    .map((chat) => ({
      id: chat.id,
      agent: chat.agent,
      title: chat.title,
      cwd: chat.cwd,
      folder: folderOf(chat.cwd),
      queued: chat.queue?.length ?? 0
    }))
  return [...panes, ...talks]
}
