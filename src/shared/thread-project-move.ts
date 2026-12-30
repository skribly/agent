/*
 * Moves an existing thread between active projects while keeping its full
 * conversation history and rejecting archived or identical project targets.
 */

export interface MoveableThread {
  id: string
  projectId?: string
  messages: readonly unknown[]
  movedAt?: number
}

export interface TargetProjectInfo {
  id: string
  archived?: boolean
}

export type ThreadMoveResult<T extends MoveableThread> =
  { ok: true; thread: T } | { ok: false; reason: 'target-archived' | 'same-project' }

export function moveThreadBetweenProjects<T extends MoveableThread>(
  thread: T,
  target: TargetProjectInfo,
  now = Date.now()
): ThreadMoveResult<T> {
  if (target.archived) {
    return { ok: false, reason: 'target-archived' }
  }
  if (thread.projectId === target.id) {
    return { ok: false, reason: 'same-project' }
  }
  return {
    ok: true,
    thread: {
      ...thread,
      projectId: target.id,
      movedAt: now
    }
  }
}
