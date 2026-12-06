/*
 * Pin and snooze controls for one agent session, used on the session list and the overview cards.
 *
 * Pin keeps the session at the top of its list. Snooze hides it from the attention inbox until an hour has
 * passed, until tomorrow morning, or for good; the person can clear the snooze from the same menu. The queue of
 * waiting work then leaves the list of sessions that need the person. Settle marks finished work: the session leaves
 * the same lists for good, with its own badge, until the person reopens it from the same menu.
 */
import { CheckCheck, Clock, Pin, PinOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { hourFromNow, isPinned, isSettled, isSnoozed, tomorrowMorning } from '@shared/session-park'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { IconButton } from '@skribly/ui/actions'
import { Popover } from './AgentToolbar'

export function useNow(every = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(timer)
  }, [every])
  return now
}

export function SessionParkControls({ id }: { id: string }) {
  const parks = useApp((s) => s.parks)
  const now = useNow()
  const park = parks[id]
  const pinned = isPinned(park)
  const snoozed = isSnoozed(park, now)
  const settled = isSettled(park)

  const apply = (patch: Parameters<typeof api.sessionPark>[1]) =>
    attempt(async () => {
      useApp.getState().set({ parks: await api.sessionPark(id, patch) })
    })

  return (
    <span className="session-park">
      <IconButton
        label={pinned ? 'Odepnij sesję' : 'Przypnij sesję'}
        size="sm"
        className={pinned ? undefined : 'hover-only'}
        onPress={() => void apply({ pinned: !pinned })}
      >
        {pinned ? <PinOff size={13} /> : <Pin size={13} />}
      </IconButton>
      <IconButton
        label={settled ? 'Otwórz sesję ponownie' : 'Oznacz sesję jako załatwioną'}
        size="sm"
        className={settled ? undefined : 'hover-only'}
        onPress={() => void apply({ settledAt: settled ? null : Date.now() })}
      >
        <CheckCheck size={13} />
      </IconButton>
      <Popover label="Odłóż sesję" width={220} active={snoozed} button={<Clock size={13} />}>
        {(close) => (
          <>
            <button
              type="button"
              className="tb-item"
              onClick={() => (void apply({ snoozeUntil: hourFromNow(Date.now()) }), close())}
            >
              Na godzinę
            </button>
            <button
              type="button"
              className="tb-item"
              onClick={() => (void apply({ snoozeUntil: tomorrowMorning(Date.now()) }), close())}
            >
              Do jutra rano
            </button>
            <button type="button" className="tb-item" onClick={() => (void apply({ snoozeUntil: 'forever' }), close())}>
              Na stałe
            </button>
            {snoozed && (
              <button type="button" className="tb-item" onClick={() => (void apply({ snoozeUntil: null }), close())}>
                Przestań odkładać
              </button>
            )}
          </>
        )}
      </Popover>
    </span>
  )
}

export function SnoozeBadge({ id }: { id: string }) {
  const park = useApp((s) => s.parks[id])
  const now = useNow()
  if (isSettled(park)) return <span className="tiny muted">Załatwiona</span>
  if (!isSnoozed(park, now)) return null
  return <span className="tiny muted">Odłożona</span>
}
