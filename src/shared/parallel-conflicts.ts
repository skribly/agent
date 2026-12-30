/*
 * Detects overlapping file modifications across parallel agent sessions sharing the same folder or
 * git worktree so users are warned before edits collide. Pure function shared between main and renderer.
 */

export interface ActiveSessionFiles {
  sessionId: string
  title: string
  agent: string
  rootPath: string
  modifiedFiles: readonly string[]
}

export interface ParallelFileConflict {
  rootPath: string
  filePath: string
  sessions: Array<{
    sessionId: string
    title: string
    agent: string
  }>
}

function normalisePath(raw: string): string {
  return raw.replaceAll('\\', '/').replace(/\/+$/u, '').trim()
}

export function detectParallelFileConflicts(sessions: readonly ActiveSessionFiles[]): ParallelFileConflict[] {
  const byRootAndFile = new Map<string, ParallelFileConflict>()

  for (const session of sessions) {
    const rootPath = normalisePath(session.rootPath)
    if (rootPath.length === 0) continue
    const seenInSession = new Set<string>()
    for (const rawFile of session.modifiedFiles) {
      const filePath = normalisePath(rawFile)
      if (filePath.length === 0 || seenInSession.has(filePath)) continue
      seenInSession.add(filePath)
      const key = `${rootPath}\0${filePath}`
      let entry = byRootAndFile.get(key)
      if (entry === undefined) {
        entry = { rootPath, filePath, sessions: [] }
        byRootAndFile.set(key, entry)
      }
      entry.sessions.push({
        sessionId: session.sessionId,
        title: session.title,
        agent: session.agent
      })
    }
  }

  const conflicts: ParallelFileConflict[] = []
  for (const entry of byRootAndFile.values()) {
    if (entry.sessions.length >= 2) {
      conflicts.push(entry)
    }
  }

  return conflicts.toSorted((a, b) => a.rootPath.localeCompare(b.rootPath) || a.filePath.localeCompare(b.filePath))
}
