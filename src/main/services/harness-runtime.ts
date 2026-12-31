/*
 * Coordinates live multi-agent sessions in the main process: tracks active
 * sessions per folder, detects parallel file edit conflicts, catches failing
 * shell retry loops, enforces concurrency and USD budget guards, and emits
 * snapshots for the renderer and Skribly Tracker.
 */

export interface HarnessSessionRecord {
  id: string
  agent: string
  model: string
  folder: string
  issueKey?: string
  status: 'running' | 'waiting' | 'finished' | 'failed'
  startedAt: number
  updatedAt: number
  touchedFiles: string[]
  inputTokens: number
  outputTokens: number
  costUsd: number
}

export interface HarnessConflict {
  folder: string
  file: string
  sessionIds: string[]
}

export interface ShellRetrySignal {
  loopDetected: boolean
  command: string
  consecutiveFailures: number
}

export interface HarnessStartDecision {
  allowed: boolean
  reasons: ('concurrency_limit' | 'budget_limit')[]
}

export interface HarnessSnapshot {
  runningCount: number
  waitingCount: number
  totalCostUsd: number
  conflicts: HarnessConflict[]
  sessions: HarnessSessionRecord[]
}

export interface HarnessRuntimeOptions {
  maxConcurrent?: number
  dailyBudgetUsd?: number
  retryThreshold?: number
  now?: () => number
}

export interface HarnessRuntime {
  canStartSession(estimatedCostUsd?: number): HarnessStartDecision
  registerSession(input: {
    id: string
    agent: string
    model: string
    folder: string
    issueKey?: string
  }): HarnessSessionRecord
  updateStatus(sessionId: string, status: HarnessSessionRecord['status']): void
  recordFileTouch(sessionId: string, filePath: string): HarnessConflict[]
  recordShellExit(sessionId: string, command: string, exitCode: number): ShellRetrySignal
  recordUsage(sessionId: string, inputTokens: number, outputTokens: number, costUsd: number): void
  getActiveConflicts(): HarnessConflict[]
  getSnapshot(): HarnessSnapshot
}

function normaliseCmd(command: string): string {
  return command.trim().replace(/\s+/g, ' ')
}

export function createHarnessRuntime(options?: HarnessRuntimeOptions): HarnessRuntime {
  const maxConcurrent = Math.max(1, options?.maxConcurrent ?? 4)
  const dailyBudgetUsd = options?.dailyBudgetUsd
  const retryThreshold = Math.max(2, options?.retryThreshold ?? 3)
  const now = options?.now ?? (() => Date.now())

  const sessions = new Map<string, HarnessSessionRecord>()
  const shellFailures = new Map<string, { command: string; count: number }>()

  function totalSpent(): number {
    let sum = 0
    for (const session of sessions.values()) {
      sum += session.costUsd
    }
    return Number(sum.toFixed(6))
  }

  function getActiveConflicts(): HarnessConflict[] {
    const byFolderFile = new Map<string, { folder: string; file: string; ids: Set<string> }>()
    for (const session of sessions.values()) {
      if (session.status !== 'running' && session.status !== 'waiting') continue
      for (const file of session.touchedFiles) {
        const key = `${session.folder}\u0000${file}`
        let entry = byFolderFile.get(key)
        if (!entry) {
          entry = { folder: session.folder, file, ids: new Set() }
          byFolderFile.set(key, entry)
        }
        entry.ids.add(session.id)
      }
    }

    const conflicts: HarnessConflict[] = []
    for (const entry of byFolderFile.values()) {
      if (entry.ids.size > 1) {
        conflicts.push({
          folder: entry.folder,
          file: entry.file,
          sessionIds: [...entry.ids].toSorted((a, b) => a.localeCompare(b))
        })
      }
    }
    return conflicts.toSorted((a, b) => a.file.localeCompare(b.file))
  }

  return {
    canStartSession(estimatedCostUsd = 0) {
      const reasons: ('concurrency_limit' | 'budget_limit')[] = []
      let running = 0
      for (const session of sessions.values()) {
        if (session.status === 'running') running += 1
      }
      if (running >= maxConcurrent) reasons.push('concurrency_limit')
      if (dailyBudgetUsd !== undefined && totalSpent() + Math.max(0, estimatedCostUsd) > dailyBudgetUsd) {
        reasons.push('budget_limit')
      }
      return { allowed: reasons.length === 0, reasons }
    },

    registerSession(input) {
      const ts = now()
      const record: HarnessSessionRecord = {
        id: input.id,
        agent: input.agent,
        model: input.model,
        folder: input.folder,
        ...(input.issueKey ? { issueKey: input.issueKey } : {}),
        status: 'running',
        startedAt: ts,
        updatedAt: ts,
        touchedFiles: [],
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0
      }
      sessions.set(record.id, record)
      return record
    },

    updateStatus(sessionId, status) {
      const record = sessions.get(sessionId)
      if (!record) return
      record.status = status
      record.updatedAt = now()
    },

    recordFileTouch(sessionId, filePath) {
      const record = sessions.get(sessionId)
      const clean = filePath.trim().replace(/\\/g, '/')
      if (record && clean && !record.touchedFiles.includes(clean)) {
        record.touchedFiles.push(clean)
        record.updatedAt = now()
      }
      return getActiveConflicts()
    },

    recordShellExit(sessionId, command, exitCode) {
      const norm = normaliseCmd(command)
      if (exitCode === 0) {
        shellFailures.delete(sessionId)
        return { loopDetected: false, command: norm, consecutiveFailures: 0 }
      }
      const prev = shellFailures.get(sessionId)
      const count = prev && prev.command === norm ? prev.count + 1 : 1
      shellFailures.set(sessionId, { command: norm, count })
      return {
        loopDetected: count >= retryThreshold,
        command: norm,
        consecutiveFailures: count
      }
    },

    recordUsage(sessionId, inputTokens, outputTokens, costUsd) {
      const record = sessions.get(sessionId)
      if (!record) return
      record.inputTokens += Math.max(0, Math.round(inputTokens))
      record.outputTokens += Math.max(0, Math.round(outputTokens))
      record.costUsd = Number((record.costUsd + Math.max(0, costUsd)).toFixed(6))
      record.updatedAt = now()
    },

    getActiveConflicts,

    getSnapshot() {
      let runningCount = 0
      let waitingCount = 0
      for (const session of sessions.values()) {
        if (session.status === 'running') runningCount += 1
        if (session.status === 'waiting') waitingCount += 1
      }
      return {
        runningCount,
        waitingCount,
        totalCostUsd: totalSpent(),
        conflicts: getActiveConflicts(),
        sessions: [...sessions.values()].toSorted((a, b) => b.updatedAt - a.updatedAt)
      }
    }
  }
}
