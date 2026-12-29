/*
 * Pin and snooze controls for one agent session, used on the session list and the overview cards.
 *
 * Pin keeps the session at the top of its list. Snooze hides it from the attention inbox until an hour has
 * passed, until tomorrow morning, or for good; the person can clear the snooze from the same menu. The queue of
 * waiting work then leaves the list of sessions that need the person. Settle marks finished work: the session leaves
 * the same lists for good, with its own badge, until the person reopens it from the same menu. When the session works
 * in a linked worktree of a project whose `.skribly/actions.json` settle command is trusted, settling also runs that
 * command there and says how it went. parkSessions and settleSessions are shared with the groups (SessionGroups.tsx)
 * and offer an Undo for a few seconds (store/archive.ts); an Undo of a settle takes the mark back, not what the
 * command did. The snooze menu also moves the session to the archive.
 * A session of an agent that is not working can also be marked as unseen from the snooze menu, so it comes back to the
 * attention inbox; while it is unseen the same item marks it as seen. Its click stays in the menu, because a click on
 * the row opens the session, which counts as seeing it.
 */
import { Archive, CheckCheck, Clock, Pin, PinOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  hourFromNow,
  isPinned,
  isSettled,
  isSnoozed,
  tomorrowMorning,
  type SessionParkPatch
} from '@shared/session-park'
import { api } from '../lib/api'
import { tr } from '../i18n/current'
import { attempt, useApp } from '../store/app'
import { applyPark, archiveSession, offerUndo } from '../store/archive'
import { canMarkUnread, setUnread } from '../lib/unread'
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

export async function parkSessions(ids: readonly string[], patch: SessionParkPatch): Promise<void> {
  const before = useApp.getState().parks
  await applyPark(ids, () => patch)
  offerUndo(ids, patch, before)
}

export async function settleSessions(ids: readonly string[]): Promise<void> {
  await parkSessions(ids, { settledAt: Date.now() })
  const results = await Promise.allSettled(ids.map((id) => runSettle(id)))
  const failed = results.find((r) => r.status === 'rejected')
  if (failed) throw failed.reason
}

async function runSettle(id: string): Promise<void> {
  const result = await api.sessionSettleActions(id)
  if (!result.ran) return
  if (!result.ok) throw new Error(tr(`Polecenie sprzątania z repozytorium nie powiodło się: ${result.message}`))
  useApp.getState().toast('ok', tr('Sesja załatwiona. Polecenie sprzątania z repozytorium zadziałało.'))
}

export function SessionParkControls({ id }: { id: string }) {
  const parks = useApp((s) => s.parks)
  const now = useNow()
  const terminal = useApp((s) => s.terminals.find((t) => t.id === id))
  const markable = canMarkUnread(terminal)
  const archivable = !terminal || (!terminal.acp && Boolean(terminal.agent || terminal.kind !== 'shell'))
  const unread = useApp((s) => s.attention.some((a) => a.id === id && !a.seen))
  const park = parks[id]
  const pinned = isPinned(park)
  const snoozed = isSnoozed(park, now)
  const settled = isSettled(park)

  const apply = (patch: SessionParkPatch) => attempt(() => parkSessions([id], patch))
  const settle = () => attempt(() => settleSessions([id]))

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
        className="hover-only"
        onPress={() => void (settled ? apply({ settledAt: null }) : settle())}
      >
        <CheckCheck size={13} />
      </IconButton>
      <Popover label="Odłóż sesję" width={220} active={snoozed} button={<Clock size={13} />}>
        {(close) => (
          <>
            {markable && (
              <button
                type="button"
                className="tb-item"
                onClick={(e) => (e.stopPropagation(), setUnread(id, !unread), close())}
              >
                {unread ? 'Oznacz sesję jako obejrzaną' : 'Oznacz sesję jako nieobejrzaną'}
              </button>
            )}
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
            {archivable && (
              <button
                type="button"
                className="tb-item"
                onClick={(e) => (e.stopPropagation(), close(), void attempt(() => archiveSession(id)))}
              >
                <Archive size={13} /> Przenieś do archiwum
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
