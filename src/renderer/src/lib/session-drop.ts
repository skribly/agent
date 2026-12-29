/*
 * Files dragged from the computer onto a session row in the sidebar of the Agents view: the session opens and gets them.
 *
 * A chat and an ACP pane take them in their composer (store/composer-files.ts); an ACP pane shown in its own window takes
 * them when it comes back. An agent in a terminal gets the paths
 * pasted on its input line without Enter, as from the paperclip of its bar, but not while it starts or asks a question,
 * because the paste would land in the answer. A plain shell and a session that has ended have no composer, so their rows
 * take no files. The handlers sit on the list and find the row by data-session; they look only at a drag that carries
 * files, so another drag over the rows is left alone.
 */
import { useState, type DragEvent, type HTMLAttributes } from 'react'
import type { TerminalInfo } from '@shared/types'
import { attempt, useApp } from '../store/app'
import { useComposerFiles } from '../store/composer-files'
import { useLayout } from '../store/layout'
import { api } from './api'
import { pastePaths } from './paste-paths'

export const takesFiles = (t: TerminalInfo | undefined): boolean =>
  Boolean(t && t.status !== 'exited' && (t.acp || t.agent))

const CONTROL = /\p{Cc}/u

export function giveFiles(id: string, t: TerminalInfo | undefined, paths: string[]): void {
  if (!t || t.acp) return useComposerFiles.getState().leave(id, paths)
  if (t.status === 'blocked' || t.status === 'starting')
    return useApp.getState().toast('info', 'Agent czeka na odpowiedź. Najpierw odpowiedz w terminalu.')
  if (paths.some((path) => CONTROL.test(path))) return useApp.getState().toast('error', 'Niepoprawna ścieżka pliku.')
  void attempt(() => api.termWrite(id, pastePaths(paths)))
}

const hasFiles = (e: DragEvent): boolean => e.dataTransfer.types.includes('Files')
const rowOf = (target: EventTarget): string | undefined => {
  const row = target instanceof Element ? target.closest('[data-session]') : null
  return row?.getAttribute('data-session') || undefined
}

interface Sessions {
  terminals: ReadonlyMap<string, TerminalInfo>
  chats: { has: (id: string) => boolean }
}

export function useSessionDrop(
  { chats, terminals }: Sessions,
  open: (id: string) => void
): { over?: string; list: HTMLAttributes<HTMLDivElement> } {
  const [over, setOver] = useState<string>()
  const targetOf = (e: DragEvent): string | undefined => {
    const id = hasFiles(e) ? rowOf(e.target) : undefined
    return id && (chats.has(id) || takesFiles(terminals.get(id))) ? id : undefined
  }
  return {
    over,
    list: {
      onDragOver: (e) => {
        const id = targetOf(e)
        if (id !== over) setOver(id)
        if (!id) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      },
      onDragLeave: (e) => {
        if (over && !e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) setOver(undefined)
      },
      onDrop: (e) => {
        const id = targetOf(e)
        setOver(undefined)
        if (!id) return
        e.preventDefault()
        const paths = Array.from(e.dataTransfer.files, (file) => window.skribly?.pathForFile(file) || '').filter(
          Boolean
        )
        if (!paths.length) return
        const tab = useLayout.getState().locate(id)
        if (tab?.zoomed && tab.zoomed !== id) useLayout.getState().zoom(tab.id)
        open(id)
        giveFiles(id, terminals.get(id), paths)
      }
    }
  }
}
