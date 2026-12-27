/*
 * Labels of agent sessions in the sidebar of the Agents view. A session can get one short label, kept in its park
 * record beside pin, snooze, settle and group, so it stays while the session exists. SessionLabelMenu, beside each
 * session, sets the label, picks one already used or removes it. SessionLabelBadge shows it on the row.
 * SessionLabelFilter lists the labels in use and limits the list to the sessions with the chosen label.
 */
import { Tag } from 'lucide-react'
import { SESSION_LABEL_MAX, sessionLabel } from '@shared/session-park'
import { Input } from '@skribly/ui/forms'
import { useState } from 'react'
import { attempt, useApp } from '../store/app'
import { Popover } from './AgentToolbar'
import { parkSessions } from './SessionParkControls'

export function SessionLabelMenu({ id, onMove }: { id: string; onMove: () => void }) {
  const parks = useApp((s) => s.parks)
  const current = parks[id]?.label
  const [draft, setDraft] = useState('')
  const names = [...new Set(Object.values(parks).flatMap((p) => p.label ?? []))].toSorted((a, b) => a.localeCompare(b))
  const set = (label: string | null) => {
    onMove()
    void attempt(() => parkSessions([id], { label }))
  }
  return (
    <span className="session-park hover-only" role="presentation" onClick={(e) => e.stopPropagation()}>
      <Popover label="Etykieta sesji" width={220} active={Boolean(current)} button={<Tag size={13} />}>
        {(close) => (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const label = sessionLabel(draft)
                if (label) set(label)
                close()
              }}
            >
              <Input
                value={draft}
                maxLength={SESSION_LABEL_MAX}
                aria-label="Nowa etykieta"
                placeholder="Nowa etykieta"
                onChange={(e) => setDraft(e.target.value)}
              />
            </form>
            {names
              .filter((name) => name !== current)
              .map((name) => (
                <button
                  key={name}
                  type="button"
                  className="tb-item"
                  translate="no"
                  onClick={() => (set(name), close())}
                >
                  {name}
                </button>
              ))}
            {current && (
              <button type="button" className="tb-item" onClick={() => (set(null), close())}>
                Usuń etykietę
              </button>
            )}
          </>
        )}
      </Popover>
    </span>
  )
}

export function SessionLabelBadge({ id }: { id: string }) {
  const label = useApp((s) => s.parks[id]?.label)
  if (!label) return null
  return (
    <span className="tiny session-label" translate="no" title={label}>
      {label}
    </span>
  )
}

export function SessionLabelFilter({ value, onChange }: { value: string; onChange: (label: string) => void }) {
  const parks = useApp((s) => s.parks)
  const names = [...new Set(Object.values(parks).flatMap((p) => p.label ?? []))].toSorted((a, b) => a.localeCompare(b))
  if (!names.length) return null
  return (
    <fieldset className="session-label-filter" aria-label="Filtruj sesje według etykiety">
      <button
        type="button"
        className={value ? 'tb-item' : 'tb-item on'}
        aria-pressed={!value}
        onClick={() => onChange('')}
      >
        Wszystkie
      </button>
      {names.map((name) => (
        <button
          key={name}
          type="button"
          className={value === name ? 'tb-item on' : 'tb-item'}
          aria-pressed={value === name}
          translate="no"
          onClick={() => onChange(value === name ? '' : name)}
        >
          {name}
        </button>
      ))}
    </fieldset>
  )
}
