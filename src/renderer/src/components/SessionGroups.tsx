/*
 * Named groups of agent sessions in the sidebar of the Agents view, above the projects.
 *
 * A group joins sessions from any project under one name (the `group` of the session's park record). A grouped session
 * is listed in its group instead of under its workspace. SessionGroups folds, pins and settles a whole group, renames it
 * and takes it apart; settling runs the settle command of each worktree, like settling one session does.
 * SessionGroupMenu, beside each session, puts it in a group, starts a new one or takes it out, and holds the items that
 * change its place in the list (SessionOrder.tsx). A session that joins or leaves a group loses its place set by hand.
 */
import { CheckCheck, ChevronDown, ChevronRight, Folders, Pencil, Pin, PinOff } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { IconButton } from '@skribly/ui/actions'
import { Input } from '@skribly/ui/forms'
import { groupName, isSettled, sessionGroups } from '@shared/session-park'
import type { TerminalStatus } from '@shared/types'
import { attempt, useApp } from '../store/app'
import { Popover } from './AgentToolbar'
import { parkSessions, settleSession } from './SessionParkControls'

interface Row {
  id: string
}

function NameField({ initial = '', label, onSave }: { initial?: string; label: string; onSave: (v: string) => void }) {
  const [value, setValue] = useState(initial)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const name = groupName(value)
        if (name) onSave(name)
      }}
    >
      <Input
        value={value}
        maxLength={60}
        aria-label={label}
        placeholder={label}
        onChange={(e) => setValue(e.target.value)}
      />
    </form>
  )
}

export function SessionGroupMenu({
  id,
  onMove,
  children
}: {
  id: string
  onMove: () => void
  children: (close: () => void) => ReactNode
}) {
  const parks = useApp((s) => s.parks)
  const current = parks[id]?.group
  const names = [...new Set(Object.values(parks).flatMap((p) => p.group ?? []))].toSorted((a, b) => a.localeCompare(b))
  const move = (group: string | null) => {
    onMove()
    void attempt(() => parkSessions([id], { group, order: null }))
  }
  return (
    <span className="session-park hover-only" role="presentation" onClick={(e) => e.stopPropagation()}>
      <Popover label="Kolejność i grupa sesji" width={240} active={Boolean(current)} button={<Folders size={13} />}>
        {(close) => (
          <>
            {children(close)}
            <NameField label="Nowa grupa" onSave={(name) => (move(name), close())} />
            {names
              .filter((name) => name !== current)
              .map((name) => (
                <button
                  key={name}
                  type="button"
                  className="tb-item"
                  translate="no"
                  onClick={() => (move(name), close())}
                >
                  {name}
                </button>
              ))}
            {current && (
              <button type="button" className="tb-item" onClick={() => (move(null), close())}>
                Wyjmij z grupy
              </button>
            )}
          </>
        )}
      </Popover>
    </span>
  )
}

export function SessionGroups<T extends Row>({
  rows,
  stateOf,
  children
}: {
  rows: readonly T[]
  stateOf: (rows: readonly T[]) => TerminalStatus | undefined
  children: (row: T) => ReactNode
}) {
  const parks = useApp((s) => s.parks)
  const [folded, setFolded] = useState<readonly string[]>([])
  return sessionGroups(rows, parks).map(({ name, items, pinned, settled }) => {
    const open = !folded.includes(name)
    const state = stateOf(items)
    const ids = items.map((i) => i.id)
    const toggleSettled = async () => {
      if (settled) return parkSessions(ids, { settledAt: null })
      const results = await Promise.allSettled(ids.filter((id) => !isSettled(parks[id])).map((id) => settleSession(id)))
      const failed = results.find((r) => r.status === 'rejected')
      if (failed) throw failed.reason
    }
    return (
      <section key={name} className="ws-group" aria-label={name}>
        <div className="ws-head">
          <button
            type="button"
            className="ws-fold"
            aria-expanded={open}
            onClick={() => setFolded(open ? [...folded, name] : folded.filter((n) => n !== name))}
          >
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <Folders size={13} />
            <strong className="grow ellipsis" translate="no">
              {name}
            </strong>
            {state && !open && <span className={`status-dot ${state}`} />}
            <span className="tiny muted">{items.length}</span>
          </button>
          <IconButton
            label={pinned ? 'Odepnij grupę' : 'Przypnij grupę'}
            size="sm"
            className={pinned ? undefined : 'hover-only'}
            onPress={() => void attempt(() => parkSessions(ids, { pinned: !pinned }))}
          >
            {pinned ? <PinOff size={13} /> : <Pin size={13} />}
          </IconButton>
          <IconButton
            label={settled ? 'Otwórz grupę ponownie' : 'Oznacz grupę jako załatwioną'}
            size="sm"
            className={settled ? undefined : 'hover-only'}
            onPress={() => void attempt(toggleSettled)}
          >
            <CheckCheck size={13} />
          </IconButton>
          <span className="hover-only">
            <Popover label="Zmień grupę" width={220} button={<Pencil size={13} />}>
              {(close) => (
                <>
                  <NameField
                    label="Nazwa grupy"
                    initial={name}
                    onSave={(next) => (void attempt(() => parkSessions(ids, { group: next })), close())}
                  />
                  <button
                    type="button"
                    className="tb-item"
                    onClick={() => (void attempt(() => parkSessions(ids, { group: null, order: null })), close())}
                  >
                    Rozwiąż grupę
                  </button>
                </>
              )}
            </Popover>
          </span>
        </div>
        {open && items.map((item) => children(item))}
      </section>
    )
  })
}
