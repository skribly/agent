/*
 * The warnings of the watch over sessions (src/main/services/session-watch.ts) in a window: the current list, how to
 * put one away and how to stop the agent it is about. The list comes as the session:warnings event and is asked for once
 * when the window opens. Opening the other session also moves the keyboard to its message field. Stopping ends the turn
 * the agent is in, the session stays open: the stop key in a terminal, a cancelled turn over ACP, the stop of a chat.
 * interruptAgent says whether there was a turn to end; the question about every agent (StopAgents.tsx) uses it too.
 */
import { create } from 'zustand'
import { pipelineWorkOf } from '@shared/pipeline-writers'
import type { SessionWarnings, WarningKind } from '@shared/session-warnings'
import { api, on } from '../lib/api'
import { attempt, useApp } from './app'
import { useChats } from './chats'

export const useSessionWarnings = create<{ warnings: SessionWarnings }>(() => ({ warnings: {} }))

export function followSessionWarnings(changed: (now: SessionWarnings, before: SessionWarnings) => void): () => void {
  let heard = false
  const take = (warnings: SessionWarnings): void => {
    const before = useSessionWarnings.getState().warnings
    useSessionWarnings.setState({ warnings })
    changed(warnings, before)
  }
  const off = on('session:warnings', (warnings) => {
    heard = true
    take(warnings)
  })
  void api.sessionWarnings().then(
    (warnings) => {
      if (!heard) take(warnings)
      return undefined
    },
    () => undefined
  )
  return () => {
    heard = true
    off()
  }
}

export const titleOfSession = (id: string): string | undefined =>
  useApp.getState().terminals.find((t) => t.id === id)?.title ??
  useChats.getState().chats.find((chat) => chat.id === id)?.title ??
  useSessionWarnings.getState().warnings[id]?.title

export function openSessionPane(id: string): void {
  const step = pipelineWorkOf(id)
  if (step) {
    useApp.getState().set({ view: 'pipelines', focusPipelineWork: step })
    return
  }
  useApp.getState().set({ view: 'agents', focusTerminal: id })
  setTimeout(() => document.querySelector<HTMLElement>(`[data-pane="${CSS.escape(id)}"] textarea`)?.focus(), 80)
}

export function stopPipelineOf(id: string): void {
  const step = pipelineWorkOf(id)
  if (step) void attempt(() => api.pipelineStop(step.runId))
}

export const putAway = (id: string, kind: WarningKind): Promise<unknown> =>
  attempt(() => api.sessionWarningDismiss(id, kind))

export async function interruptAgent(id: string): Promise<boolean> {
  const { chats, stop } = useChats.getState()
  const chat = chats.find((one) => one.id === id)
  if (!chat) return api.termInterrupt(id)
  if (chat.busy) stop(id)
  return chat.busy
}

export function stopAgent(id: string): void {
  void attempt(async () => {
    if (!(await interruptAgent(id))) useApp.getState().toast('info', 'Agent już nie pracuje. Nic nie wysłano.')
  })
}
