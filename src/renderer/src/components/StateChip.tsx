/*
 * The state of an agent session as a coloured dot with its name, and the names of all states.
 */
import type { TerminalStatus } from '@shared/types'

export const STATUS_LABEL: Record<TerminalStatus, string> = {
  starting: 'startuje',
  working: 'pracuje',
  blocked: 'czeka na decyzję',
  done: 'skończył',
  idle: 'gotowy',
  exited: 'zakończony'
}

export function StateChip({ status }: { status: TerminalStatus }) {
  return (
    <span className={`state s-${status}`}>
      <span className={`status-dot ${status}`} /> {STATUS_LABEL[status]}
    </span>
  )
}
