/*
 * Shared shapes of an ACP session shown in a pane: the start request from the registry list, one line of the pane's
 * transcript (the person's prompt, the agent's message, a tool call, the plan or a note), and the transcript answer.
 * The pane itself is a TerminalInfo with the field acp set, so it sits beside the PTY sessions in the Agents layout.
 * This file imports nothing from Node or Electron.
 */
import type { TerminalInfo } from './types'

export interface AcpPlanItem {
  content: string
  status: 'pending' | 'in_progress' | 'completed'
}

export interface AcpPaneStart {
  agentId: string
  cwd: string
  projectId?: string
  worktree?: string
  prompt?: string
}

export type AcpLineKind = 'user' | 'agent' | 'tool' | 'plan' | 'note'

export interface AcpLine {
  id: number
  kind: AcpLineKind
  text: string
  status?: string
}

export interface AcpTranscript {
  id: string
  lines: AcpLine[]
  plan: AcpPlanItem[]
}

export interface AcpRegistryChoice {
  id: string
  name: string
  version: string
  description: string
  installCommandText?: string
  startable: boolean
}

export const isAcpPane = (t: Pick<TerminalInfo, 'acp'>): boolean => t.acp !== undefined
