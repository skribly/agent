/*
 * Manages the project shell shown in the expandable bottom terminal panel.
 * It is used by the code view to reuse, restart, resize, and focus a hidden terminal session.
 *
 * Bottom panel (Ctrl+backtick): a shell in the project directory. There is one session per project, so
 * toggling the panel starts no new one. The session is hidden, so the Agents view does not place it in its
 * layout. It lives in memory only.
 */

import { RotateCcw, SquareTerminal, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Project } from '@shared/types'
import { api } from '../../lib/api'
import { attempt, useApp } from '../../store/app'
import { TerminalView } from '../TerminalView'
import { Spinner } from '../ui'
import { useCode } from './store'
import { IconButton } from '@skribly/ui/actions'

const sessions = new Map<string, string>()
const KEY = 'skribly.code.shells'

const savedIds = (): Record<string, string> => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || '{}')
  } catch {
    return {}
  }
}
const remember = (projectId: string, id: string) => {
  sessions.set(projectId, id)
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...savedIds(), [projectId]: id }))
  } catch {}
}

async function shellFor(project: Project, fresh = false): Promise<string> {
  const known = sessions.get(project.id) || savedIds()[project.id]
  if (known && !fresh) {
    const live = (await api.termList().catch(() => [])).find((t) => t.id === known && t.status !== 'exited')
    if (live) {
      sessions.set(project.id, known)
      return known
    }
  }
  if (known && fresh) await api.termKill(known).catch(() => undefined)
  const t = await api.termCreate({
    kind: 'shell',
    cwd: project.path,
    projectId: project.id,
    title: `Terminal · ${project.name}`,
    hidden: true
  })
  remember(project.id, t.id)
  return t.id
}

export function BottomPanel({ project }: { project: Project }) {
  const height = useCode((s) => s.panelHeight)
  const setCode = useCode((s) => s.set)
  const [shell, setShell] = useState<{ project: string; id?: string }>()
  const id = shell?.project === project.id ? shell.id : undefined
  const exited = useApp((s) => (id ? s.terminals.find((t) => t.id === id)?.status === 'exited' : false))

  useEffect(() => {
    let alive = true
    void attempt(async () => {
      const tid = await shellFor(project)
      if (alive) setShell({ project: project.id, id: tid })
    })
    return () => {
      alive = false
    }
  }, [project])

  useEffect(() => {
    if (!id) return
    void api.termSeen(id).catch(() => undefined)
    const t = setTimeout(() => document.querySelector<HTMLElement>('.bottom-panel .xterm-helper-textarea')?.focus(), 60)
    return () => clearTimeout(t)
  }, [id])

  const restart = () =>
    attempt(async () => {
      setShell({ project: project.id })
      setShell({ project: project.id, id: await shellFor(project, true) })
    })

  const nudge = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const delta = e.key === 'ArrowUp' ? 20 : -20
    setCode({ panelHeight: Math.min(Math.max(120, height + delta), window.innerHeight - 220) })
  }

  const drag = (e: React.MouseEvent) => {
    e.preventDefault()
    const startY = e.clientY
    const start = height
    document.body.classList.add('resizing')
    document.body.style.cursor = 'row-resize'
    const move = (ev: MouseEvent) =>
      setCode({ panelHeight: Math.min(Math.max(120, start + startY - ev.clientY), window.innerHeight - 220) })
    const up = () => {
      document.body.classList.remove('resizing')
      document.body.style.cursor = ''
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  return (
    <div className="bottom-panel" style={{ height }}>
      <div
        className="splitter col"
        onMouseDown={drag}
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-valuenow={height}
        aria-label="Zmień wysokość panelu"
        onKeyDown={nudge}
      />
      <div className="bottom-head">
        <SquareTerminal size={14} /> <span className="grow ellipsis">Terminal · {project.name}</span>
        {exited && <span className="badge warn">zakończony</span>}
        <IconButton label="Nowa powłoka" size="sm" onPress={() => void restart()}>
          <RotateCcw />
        </IconButton>
        <IconButton label="Ukryj panel (⌃`)" size="sm" onPress={() => setCode({ panelOpen: false })}>
          <X />
        </IconButton>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        {id ? (
          <TerminalView key={id} id={id} />
        ) : (
          <div className="empty">
            <Spinner />
          </div>
        )}
      </div>
    </div>
  )
}
