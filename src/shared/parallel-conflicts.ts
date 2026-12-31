/*
 * Finds the files that two sessions change at the same time, so the person hears about it before the changes collide.
 * A pure function over the last turn of every session.
 *
 * Only turns that overlap in time count: an agent that starts after the other one finished reads what the other left,
 * and that is no conflict. Paths are absolute, so sessions in separate worktrees never share a file. A session that
 * shares nothing is left out of the answer.
 */
export interface SessionTurn {
  id: string
  start: number
  end?: number
  files: Iterable<string>
}

export interface SharedFiles {
  files: string[]
  sessions: string[]
}

const overlap = (a: SessionTurn, b: SessionTurn): boolean =>
  a.start < (b.end ?? Infinity) && b.start < (a.end ?? Infinity)

export function sharedFiles(turns: readonly SessionTurn[]): Map<string, SharedFiles> {
  const byFile = new Map<string, SessionTurn[]>()
  for (const turn of turns)
    for (const file of new Set(turn.files)) byFile.set(file, [...(byFile.get(file) ?? []), turn])
  const found = new Map<string, SharedFiles>()
  for (const [file, all] of [...byFile].toSorted(([a], [b]) => a.localeCompare(b)))
    for (const turn of all) {
      const others = all.filter((other) => other.id !== turn.id && overlap(turn, other)).map((other) => other.id)
      if (!others.length) continue
      const had = found.get(turn.id) ?? { files: [], sessions: [] }
      found.set(turn.id, {
        files: [...had.files, file],
        sessions: [...new Set([...had.sessions, ...others])].toSorted((a, b) => a.localeCompare(b))
      })
    }
  return found
}
