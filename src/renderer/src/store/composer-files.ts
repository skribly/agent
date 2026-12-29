/*
 * Files that another view left for the composer of a session: files dropped on its row in the sidebar of the Agents
 * view. They wait here, in memory, until the composer of that session is on screen and takes them once
 * (useWaitingFiles), so the same rules hold as for a file added in the composer itself.
 */
import { useEffect, useEffectEvent } from 'react'
import { create } from 'zustand'

interface WaitingFiles {
  waiting: Record<string, string[]>
  leave: (id: string, paths: readonly string[]) => void
  claim: (id: string) => string[]
}

export const useComposerFiles = create<WaitingFiles>((set, get) => ({
  waiting: {},
  leave: (id, paths) => {
    if (!paths.length) return
    const { waiting } = get()
    set({ waiting: { ...waiting, [id]: [...new Set([...(waiting[id] ?? []), ...paths])] } })
  },
  claim: (id) => {
    const { [id]: paths = [], ...rest } = get().waiting
    if (paths.length) set({ waiting: rest })
    return paths
  }
}))

export function useWaitingFiles(id: string, take: (paths: string[]) => void): void {
  const waiting = useComposerFiles((s) => s.waiting[id])
  const onWaiting = useEffectEvent(() => {
    const paths = useComposerFiles.getState().claim(id)
    if (paths.length) take(paths)
  })
  useEffect(() => {
    if (waiting) onWaiting()
  }, [waiting])
}
