/*
 * The state of an agent session as a coloured dot with its name, and the names of all states.
 */
import type { TerminalStatus } from '@shared/types'

export type SessionStatus = TerminalStatus | 'failed'

export const STATUS_LABEL: Record<SessionStatus, string> = {
  starting: 'startuje',
  working: 'pracuje',
  blocked: 'czeka na decyzję',
  failed: 'zakończył się błędem',
  done: 'skończył',
  idle: 'gotowy',
  exited: 'zakończony'
}

export function StateChip({ status }: { status: SessionStatus }) {
  return (
    <span className={`state s-${status}`}>
      <span className={`status-dot ${status}`} /> {STATUS_LABEL[status]}
    </span>
  )
}
