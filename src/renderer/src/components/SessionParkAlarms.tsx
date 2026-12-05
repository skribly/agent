/*
 * When a timed snooze ends, refresh the attention inbox so the session is listed again without a click.
 */
import { useEffect } from 'react'
import { api } from '../lib/api'
import { useApp } from '../store/app'

export function SessionParkAlarms() {
  const parks = useApp((s) => s.parks)
  useEffect(() => {
    const now = Date.now()
    const waits = Object.values(parks)
      .map((p) => p.snoozeUntil)
      .filter((t): t is number => typeof t === 'number' && t > now)
    if (!waits.length) return
    const timer = setTimeout(
      () => {
        void api.attentionList().then((a) => useApp.getState().set({ attention: a.entries, attentionCount: a.count }))
        useApp.getState().set({ parks: { ...useApp.getState().parks } })
      },
      Math.min(...waits) - now
    )
    return () => clearTimeout(timer)
  }, [parks])
  return null
}
