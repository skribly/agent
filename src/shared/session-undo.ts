/*
 * Implements a short-lived undo stack for reversible session actions such as
 * unpinning, settling, snoozing, or archiving a thread.
 */

export type UndoableSessionAction = 'unpin' | 'settle' | 'snooze' | 'archive'

export interface SessionUndoEntry<TState = Record<string, unknown>> {
  id: string
  sessionId: string
  action: UndoableSessionAction
  previousState: TState
  createdAt: number
  expiresAt: number
}

const DEFAULT_UNDO_TTL_MS = 5_000

export function pruneExpiredUndos<TState>(
  stack: readonly SessionUndoEntry<TState>[],
  now = Date.now()
): SessionUndoEntry<TState>[] {
  return stack.filter((entry) => entry.expiresAt > now)
}

export function pushSessionUndo<TState>(
  stack: readonly SessionUndoEntry<TState>[],
  input: {
    id: string
    sessionId: string
    action: UndoableSessionAction
    previousState: TState
  },
  options?: { now?: number; ttlMs?: number; maxEntries?: number }
): SessionUndoEntry<TState>[] {
  const now = options?.now ?? Date.now()
  const ttlMs = Math.max(500, options?.ttlMs ?? DEFAULT_UNDO_TTL_MS)
  const maxEntries = Math.max(1, options?.maxEntries ?? 10)
  const active = pruneExpiredUndos(stack, now).filter((entry) => entry.id !== input.id)
  const next: SessionUndoEntry<TState> = {
    ...input,
    createdAt: now,
    expiresAt: now + ttlMs
  }
  return [...active, next].slice(-maxEntries)
}

export function consumeSessionUndo<TState>(
  stack: readonly SessionUndoEntry<TState>[],
  undoId?: string,
  now = Date.now()
): { entry?: SessionUndoEntry<TState>; remaining: SessionUndoEntry<TState>[] } {
  const active = pruneExpiredUndos(stack, now)
  if (active.length === 0) return { remaining: [] }

  const index = undoId ? active.findIndex((entry) => entry.id === undoId) : active.length - 1
  if (index < 0) return { remaining: active }

  const entry = active[index]
  const remaining = [...active.slice(0, index), ...active.slice(index + 1)]
  return { entry, remaining }
}
