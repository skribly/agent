/*
 * The start queue strip: shows the jobs waiting or starting in the background queue (batch estimates, resumed work),
 * with the number of concurrent starts allowed, and clears the finished ones. The state comes from the main process
 * and is kept up to date by the `queue:state` event; nothing is polled.
 */

import { CheckCircle2, CircleAlert, Loader2, Timer } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { QueueItem, QueueState } from '@shared/types'
import { Button } from '@skribly/ui/actions'
import { api, on } from '../lib/api'
import { attempt } from '../store/app'
import { LimitHoldBar } from './LimitHoldBar'

export function useQueue(): QueueState | undefined {
  const [state, setState] = useState<QueueState>()
  useEffect(() => {
    let live = true
    void api.startQueueState().then(
      (s) => live && setState(s),
      () => undefined
    )
    const off = on('queue:state', setState)
    return () => {
      live = false
      off()
    }
  }, [])
  return state
}

const ICON: Record<QueueItem['status'], typeof Timer> = {
  waiting: Timer,
  starting: Loader2,
  done: CheckCircle2,
  failed: CircleAlert
}
const STATUS_TEXT: Record<QueueItem['status'], string> = {
  waiting: 'czeka',
  starting: 'startuje',
  done: 'uruchomione',
  failed: 'nie udało się'
}

export function StartQueue() {
  const state = useQueue()
  if (!state?.items.length) return null
  const finished = state.items.some((i) => i.status === 'done' || i.status === 'failed')
  return (
    <div className="card flat col start-queue" style={{ gap: 4 }} aria-live="polite">
      <div className="row">
        <strong className="grow small">{`Kolejka startów (naraz: ${state.limit})`}</strong>
        {finished && (
          <Button variant="outline" size="sm" onPress={() => void attempt(() => api.startQueueClear())}>
            Wyczyść zakończone
          </Button>
        )}
      </div>
      {state.items.map((item) => {
        const Icon = ICON[item.status]
        const held = item.status === 'waiting' ? item.hold : undefined
        return (
          <div key={item.id} className="col" style={{ gap: 2 }}>
            <div className={`row tiny queue-${item.status}`} style={{ gap: 6 }}>
              <Icon size={12} />
              <span className="grow ellipsis">{item.label}</span>
              {!held && (
                <span className="muted" title={item.error}>
                  {STATUS_TEXT[item.status]}
                  {item.error ? `: ${item.error}` : ''}
                </span>
              )}
            </div>
            {held && <LimitHoldBar hold={held} target={{ kind: 'queue', id: item.id }} itemName={item.label} />}
          </div>
        )
      })}
    </div>
  )
}
