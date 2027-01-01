/*
 * The goal of a chat under the message field: a field of one line while it is written, and then one line with the goal
 * and a menu that pauses, resumes, closes, changes or clears it. An active goal is sent with every turn.
 */
import { Check, Ellipsis, Pause, Pencil, Play, Target, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button, IconButton } from '@skribly/ui/actions'
import { DropdownMenu, MenuItem } from '@skribly/ui/overlays'
import { useChats, type Chat } from '../store/chats'

interface GoalFieldProps {
  chat: Chat
  onEditing: (editing: boolean) => void
}

interface ChatGoalProps extends GoalFieldProps {
  editing: boolean
}

function GoalField({ chat, onEditing }: GoalFieldProps) {
  const [draft, setDraft] = useState(chat.goal?.text || '')
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])
  const save = () => {
    const text = draft.trim()
    if (!text) return
    useChats.getState().patch(chat.id, { goal: { text, status: 'active' } })
    onEditing(false)
  }
  return (
    <div className="toolbar-row composer-goal">
      <input
        ref={field}
        className="sk-input grow"
        value={draft}
        placeholder="Cel tej sesji"
        aria-label="Cel tej sesji"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            save()
          }
          if (e.key === 'Escape') onEditing(false)
        }}
      />
      <Button size="sm" isDisabled={!draft.trim()} onPress={save}>
        Zapisz cel
      </Button>
      <Button variant="outline" size="sm" onPress={() => onEditing(false)}>
        Anuluj
      </Button>
    </div>
  )
}

const NAME = { active: 'Cel', paused: 'Cel wstrzymany', met: 'Cel osiągnięty' } as const

export function ChatGoal({ chat, editing, onEditing }: ChatGoalProps) {
  const { goal } = chat
  if (editing) return <GoalField chat={chat} onEditing={onEditing} />
  if (!goal) return null
  const mark = (status: typeof goal.status) => useChats.getState().patch(chat.id, { goal: { text: goal.text, status } })
  return (
    <div className="toolbar-row composer-goal">
      <Target size={13} aria-hidden />
      <span className="small ellipsis grow" title={goal.text}>
        {`${NAME[goal.status]}: ${goal.text}`}
      </span>
      <DropdownMenu
        placement="top end"
        trigger={
          <IconButton label="Opcje celu" size="sm">
            <Ellipsis size={15} />
          </IconButton>
        }
      >
        {goal.status === 'active' && (
          <MenuItem icon={<Pause size={13} />} onAction={() => mark('paused')}>
            Wstrzymaj cel
          </MenuItem>
        )}
        {goal.status === 'paused' && (
          <MenuItem icon={<Play size={13} />} onAction={() => mark('active')}>
            Wznów cel
          </MenuItem>
        )}
        {goal.status !== 'met' && (
          <MenuItem icon={<Check size={13} />} onAction={() => mark('met')}>
            Oznacz cel jako osiągnięty
          </MenuItem>
        )}
        <MenuItem icon={<Pencil size={13} />} onAction={() => onEditing(true)}>
          Zmień cel
        </MenuItem>
        <MenuItem
          icon={<Trash2 size={13} />}
          tone="danger"
          onAction={() => useChats.getState().patch(chat.id, { goal: undefined })}
        >
          Wyczyść cel
        </MenuItem>
      </DropdownMenu>
    </div>
  )
}
