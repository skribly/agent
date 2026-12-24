/*
 * Marks a finished or unseen session as looked at while its pane is on screen and the window has the focus,
 * unless the person marked it as unseen and has not opened it anew (unread.ts).
 */
import { useEffect } from 'react'
import type { TerminalInfo } from '@shared/types'
import { useApp } from '../store/app'
import { api } from './api'
import { useUnreadHold } from './unread'

export function useMarkSeen(t: TerminalInfo | undefined, visible: boolean): void {
  const id = t?.id
  const status = t?.status
  const unseen = useApp((s) => s.attention.some((a) => a.id === id && !a.seen))
  const held = useUnreadHold(id ?? '', visible)
  useEffect(() => {
    if (!id || !visible || held || (status !== 'done' && !unseen)) return
    const mark = () => document.hasFocus() && void api.termSeen(id)
    mark()
    window.addEventListener('focus', mark)
    return () => window.removeEventListener('focus', mark)
  }, [visible, held, status, id, unseen])
}
