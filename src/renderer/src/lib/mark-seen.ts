/*
 * Marks a finished or unseen session as looked at while its pane is on screen and the window has the focus.
 */
import { useEffect } from 'react'
import type { TerminalInfo } from '@shared/types'
import { useApp } from '../store/app'
import { api } from './api'

export function useMarkSeen(t: TerminalInfo | undefined, visible: boolean): void {
  const id = t?.id
  const status = t?.status
  const unseen = useApp((s) => s.attention.some((a) => a.id === id && !a.seen))
  useEffect(() => {
    if (!id || !visible || (status !== 'done' && !unseen)) return
    const mark = () => document.hasFocus() && void api.termSeen(id)
    mark()
    window.addEventListener('focus', mark)
    return () => window.removeEventListener('focus', mark)
  }, [visible, status, id, unseen])
}
