/*
 * The field that takes the place of a name while it is being changed: the name of a card, of a session in the sidebar
 * and of a panel in the Agents view. Enter saves a name that is not empty, Escape and leaving the field keep the old
 * one. The field takes the focus with the whole name selected, and its clicks and keys do not reach the row it is in.
 */

import { useState } from 'react'
import { RefInput } from './ui'

const selectOnMount = (el: HTMLInputElement | null) => {
  el?.focus()
  el?.select()
}

export function NameInput({
  value,
  label,
  onSave,
  onClose
}: {
  value: string
  label: string
  onSave: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(value)
  return (
    <RefInput
      ref={selectOnMount}
      className="name-input"
      aria-label={label}
      value={name}
      draggable
      onDragStart={(e) => (e.preventDefault(), e.stopPropagation())}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onChange={(e) => setName(e.target.value)}
      onBlur={onClose}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter' && name.trim()) onSave(name.trim())
        if (e.key === 'Enter' || e.key === 'Escape') onClose()
      }}
    />
  )
}
