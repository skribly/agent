/*
 * This component displays Docker health in the application status bar.
 * It listens for Docker events, reports alerts, and opens the Docker view when selected.
 *
 * The status bar item shows the count of containers that need attention. It also holds the global reactions
 * to Docker events: an alert becomes an in-app notice, and a click on the system notification opens the
 * Docker view on that container. The first read is explicit because the background watcher only sends
 * changes once something happens.
 */
import { Container } from 'lucide-react'
import { useEffect } from 'react'
import { isProblem } from '@shared/docker'
import { api, on } from '../lib/api'
import { useApp } from '../store/app'

export function DockerStatus() {
  const problems = useApp((s) => s.dockerProblems)
  const enabled = useApp((s) => s.settings?.docker?.enabled !== false)
  const set = useApp((s) => s.set)

  useEffect(() => {
    const offs = [
      on('docker:changed', (p) => set({ dockerProblems: p.available ? p.problems : undefined })),
      on('docker:alert', (a) => {
        const { view, toast } = useApp.getState()
        toast(
          a.kind === 'unhealthy' ? 'info' : 'error',
          `${a.message}${view === 'docker' ? '' : ' Otwórz widok Docker, żeby zobaczyć logi.'}`
        )
      }),
      on('docker:open', (p) => set({ view: 'docker', dockerFocus: p.containerId }))
    ]
    return () => offs.forEach((o) => o())
  }, [set])

  useEffect(() => {
    if (!enabled) return set({ dockerProblems: undefined })
    let alive = true
    void api
      .dockerInfo()
      .then(async (info) => {
        if (!alive || !info.running) return
        const list = await api.dockerContainers()
        if (alive) set({ dockerProblems: list.filter(isProblem).length })
        return undefined
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [enabled, set])

  if (!enabled || problems === undefined) return null
  return (
    <button
      type="button"
      className="item clickable"
      style={{
        background: 'none',
        border: 0,
        padding: 0,
        ...(problems ? { color: 'var(--danger)' } : undefined)
      }}
      onClick={() => set({ view: 'docker' })}
      title={
        problems
          ? 'Kontenery z problemem (awaria, unhealthy, pętla restartów) — kliknij, żeby zobaczyć'
          : 'Docker działa, wszystkie kontenery w porządku'
      }
    >
      <Container size={13} /> {problems ? `${problems} z problemem` : 'Docker OK'}
    </button>
  )
}
