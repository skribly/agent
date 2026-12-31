/*
 * Wraps HarnessRuntime with typed push-event subscriptions for the renderer
 * and Skribly Tracker sync: emits snapshot updates, parallel file-conflict
 * alerts, and shell retry-loop warnings while isolating listener errors.
 */

import {
  createHarnessRuntime,
  type HarnessConflict,
  type HarnessRuntime,
  type HarnessRuntimeOptions,
  type HarnessSessionRecord,
  type HarnessSnapshot,
  type ShellRetrySignal
} from './harness-runtime'

export type HarnessEvent =
  | { type: 'snapshot'; snapshot: HarnessSnapshot }
  | { type: 'conflict'; sessionId: string; conflicts: HarnessConflict[] }
  | { type: 'retry_loop'; sessionId: string; signal: ShellRetrySignal }

export type HarnessListener = (event: HarnessEvent) => void

export interface ObservableHarnessRuntime extends HarnessRuntime {
  subscribe(listener: HarnessListener): () => void
}

export function createObservableHarnessRuntime(options?: HarnessRuntimeOptions): ObservableHarnessRuntime {
  const inner = createHarnessRuntime(options)
  const listeners = new Set<HarnessListener>()

  function emit(event: HarnessEvent): void {
    for (const listener of listeners) {
      try {
        listener(event)
      } catch {
        continue
      }
    }
  }

  function emitSnapshot(): void {
    emit({ type: 'snapshot', snapshot: inner.getSnapshot() })
  }

  return {
    canStartSession: (estimatedCostUsd) => inner.canStartSession(estimatedCostUsd),
    getActiveConflicts: () => inner.getActiveConflicts(),
    getSnapshot: () => inner.getSnapshot(),

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    registerSession(input): HarnessSessionRecord {
      const record = inner.registerSession(input)
      emitSnapshot()
      return record
    },

    updateStatus(sessionId, status): void {
      inner.updateStatus(sessionId, status)
      emitSnapshot()
    },

    recordFileTouch(sessionId, filePath): HarnessConflict[] {
      const conflicts = inner.recordFileTouch(sessionId, filePath)
      if (conflicts.length > 0) {
        emit({ type: 'conflict', sessionId, conflicts })
      }
      emitSnapshot()
      return conflicts
    },

    recordShellExit(sessionId, command, exitCode): ShellRetrySignal {
      const signal = inner.recordShellExit(sessionId, command, exitCode)
      if (signal.loopDetected) {
        emit({ type: 'retry_loop', sessionId, signal })
      }
      return signal
    },

    recordUsage(sessionId, inputTokens, outputTokens, costUsd): void {
      inner.recordUsage(sessionId, inputTokens, outputTokens, costUsd)
      emitSnapshot()
    }
  }
}
