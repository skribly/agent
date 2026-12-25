/*
 * Marking a seen agent session as unseen again. A pane on screen in the focused window normally counts as seen at once,
 * so the mark is held for that session until the person opens it anew: leaves its pane and comes back, or clicks in it.
 * Only a session of an agent that is not working has something to come back to; ACP panes have no attention mark.
 */
import { useEffect } from 'react'
import { create } from 'zustand'
import type { TerminalInfo } from '@shared/types'
import { attempt, useApp } from '../store/app'
import { api } from './api'

const useHeld = create<{ ids: string[] }>(() => ({ ids: [] }))

export const releaseUnread = (id: string): void => {
  if (useHeld.getState().ids.includes(id)) useHeld.setState((s) => ({ ids: s.ids.filter((x) => x !== id) }))
}

export const canMarkUnread = (t: TerminalInfo | undefined): t is TerminalInfo =>
  Boolean(
    t && !t.acp && !t.hidden && (t.agent || t.kind !== 'shell') && t.status !== 'working' && t.status !== 'starting'
  )

export const isUnread = (id: string): boolean => useApp.getState().attention.some((a) => a.id === id && !a.seen)

export function setUnread(id: string, unread: boolean): void {
  releaseUnread(id)
  if (unread) useHeld.setState((s) => ({ ids: [...s.ids, id] }))
  void attempt(() => (unread ? api.termUnseen(id) : api.termSeen(id)))
}

export function useUnreadHold(id: string, visible: boolean): boolean {
  useEffect(() => {
    if (!visible) return
    releaseUnread(id)
    return () => releaseUnread(id)
  }, [id, visible])
  return useHeld((s) => s.ids.includes(id))
}
