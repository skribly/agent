/*
 * The goal of a chat above the message field: its text on one line and a menu to pause, resume, finish, change or clear it.
 */
import { Ellipsis, Target } from 'lucide-react'
import { IconButton } from '@skribly/ui/actions'
import { DropdownMenu, MenuItem } from '@skribly/ui/overlays'
import { tr } from '../i18n'
import { afterMenu } from './ComposerMenu'
import type { Chat } from '../store/chats'

type Goal = NonNullable<Chat['goal']>

const STATE: Record<Goal['status'], string> = { active: 'Cel', paused: 'Cel wstrzymany', met: 'Cel osiągnięty' }

export function GoalBar({
  goal,
  onGoal,
  onEdit
}: {
  goal: Goal
  onGoal: (goal: Goal | undefined) => void
  onEdit: () => void
}) {
  const turn = (status: Goal['status']) => onGoal({ text: goal.text, status })
  return (
    <div className="composer-goal">
      <Target size={13} aria-hidden />
      <span className="small ellipsis grow" title={goal.text}>
        <span className="muted">{tr(STATE[goal.status])}:</span> <span data-no-i18n>{goal.text}</span>
      </span>
      <DropdownMenu
        placement="top end"
        trigger={
          <IconButton label="Działania celu" size="sm">
            <Ellipsis size={14} />
          </IconButton>
        }
      >
        {goal.status === 'active' && <MenuItem onAction={() => turn('paused')}>{tr('Wstrzymaj cel')}</MenuItem>}
        {goal.status === 'paused' && <MenuItem onAction={() => turn('active')}>{tr('Wznów cel')}</MenuItem>}
        {goal.status !== 'met' && <MenuItem onAction={() => turn('met')}>{tr('Oznacz cel jako osiągnięty')}</MenuItem>}
        <MenuItem onAction={() => afterMenu(onEdit)}>{tr('Zmień cel')}</MenuItem>
        <MenuItem onAction={() => onGoal(undefined)}>{tr('Wyczyść cel')}</MenuItem>
      </DropdownMenu>
    </div>
  )
}
