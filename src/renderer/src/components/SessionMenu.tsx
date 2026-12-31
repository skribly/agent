/*
 * The one menu of a session in the sidebar of the Agents view. The row is narrow, so it has a single button that takes
 * the place of the state's name while the row is pointed at or holds the focus; the title stays readable. The menu pins,
 * settles, moves, archives and marks the session as unseen at once; the label with the note, the group and the snooze
 * open under their own line, one at a time. A click in the menu never reaches the row, where it would open the session.
 * SessionPinMark is the sign of a pinned session on its row.
 */
import { CheckCheck, ChevronDown, ChevronRight, Clock, Ellipsis, Folders, Pin, PinOff, Tag } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { isPinned } from '@shared/session-park'
import { useApp } from '../store/app'
import { Popover } from './AgentToolbar'
import { SessionGroupItems } from './SessionGroups'
import { SessionLabelItems } from './SessionLabels'
import { OrderItems, type SessionOrder } from './SessionOrder'
import { ArchiveItem, SeenItem, SnoozeItems, useSessionPark } from './SessionParkControls'

interface MenuProps {
  id: string
  order: SessionOrder
  onMove: () => void
}

interface ItemsProps extends MenuProps {
  close: () => void
}

interface SessionMenuProps extends MenuProps {
  title: string
}

function Section({
  label,
  icon,
  open,
  onToggle,
  children
}: {
  label: string
  icon: ReactNode
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <>
      <button type="button" className="tb-item" aria-expanded={open} onClick={onToggle}>
        {icon} <span className="grow">{label}</span> {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {open && <div className="session-menu-part">{children}</div>}
    </>
  )
}

function Items({ id, order, onMove, close }: ItemsProps) {
  const [part, setPart] = useState<'label' | 'group' | 'snooze'>()
  const { pinned, settled, togglePin, toggleSettled } = useSessionPark(id)
  const section = (name: NonNullable<typeof part>) => ({
    open: part === name,
    onToggle: () => setPart(part === name ? undefined : name)
  })
  return (
    <>
      <button type="button" className="tb-item" onClick={() => (close(), togglePin())}>
        {pinned ? <PinOff size={13} /> : <Pin size={13} />} {pinned ? 'Odepnij sesję' : 'Przypnij sesję'}
      </button>
      <button type="button" className="tb-item" onClick={() => (close(), toggleSettled())}>
        <CheckCheck size={13} /> {settled ? 'Otwórz sesję ponownie' : 'Oznacz sesję jako załatwioną'}
      </button>
      <OrderItems id={id} order={order} close={close} />
      <Section label="Etykieta i notatka sesji" icon={<Tag size={13} />} {...section('label')}>
        <SessionLabelItems id={id} close={close} onMove={onMove} />
      </Section>
      <Section label="Grupa sesji" icon={<Folders size={13} />} {...section('group')}>
        <SessionGroupItems id={id} close={close} onMove={onMove} />
      </Section>
      <Section label="Odłóż sesję" icon={<Clock size={13} />} {...section('snooze')}>
        <SnoozeItems id={id} close={close} />
      </Section>
      <SeenItem id={id} close={close} />
      <ArchiveItem id={id} close={close} />
    </>
  )
}

export function SessionMenu({ title, ...props }: SessionMenuProps) {
  return (
    <span className="session-park hover-only" role="presentation" onClick={(e) => e.stopPropagation()}>
      <Popover label="Działania sesji" shown={title} width={260} button={<Ellipsis size={14} />}>
        {(close) => <Items {...props} close={close} />}
      </Popover>
    </span>
  )
}

export function SessionPinMark({ id }: { id: string }) {
  if (!isPinned(useApp((s) => s.parks[id]))) return null
  return (
    <span className="session-note" title="Przypięta">
      <Pin size={12} aria-hidden />
      <span className="sr-only">Przypięta</span>
    </span>
  )
}
