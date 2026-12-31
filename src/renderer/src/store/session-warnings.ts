/*
 * The warnings of the watch over sessions (src/main/services/session-watch.ts) in a window: the current list, how to
 * put one away and how to stop the agent it is about. The list comes as the session:warnings event and is asked for once
 * when the window opens. Opening the other session also moves the keyboard to its message field; a step of a pipeline
 * opens in the Pipelines view. Stopping ends the turn the agent is in, the session stays open: Esc in a terminal, a
 * cancelled turn over ACP, the stop of a chat. For a step of a pipeline it stops the run.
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
  const pipelineWork = pipelineWorkOf(id)
  if (pipelineWork) {
    useApp.getState().set({ view: 'pipelines', focusPipelineWork: pipelineWork })
    return
  }
  useApp.getState().set({ view: 'agents', focusTerminal: id })
  setTimeout(() => document.querySelector<HTMLElement>(`[data-pane="${CSS.escape(id)}"] textarea`)?.focus(), 80)
}

export const putAway = (id: string, kind: WarningKind): Promise<unknown> =>
  attempt(() => api.sessionWarningDismiss(id, kind))

export function stopAgent(id: string): void {
  const pipelineWork = pipelineWorkOf(id)
  if (pipelineWork) {
    void attempt(() => api.pipelineStop(pipelineWork.runId))
    return
  }
  if (useChats.getState().chats.some((chat) => chat.id === id)) {
    useChats.getState().stop(id)
    return
  }
  void attempt(async () => {
    if (!(await api.termInterrupt(id))) useApp.getState().toast('info', 'Agent już nie pracuje. Nic nie wysłano.')
  })
}
