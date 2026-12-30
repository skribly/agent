/*
 * Computes comparison specs between any two chosen git commits or any two
 * session turns, including changed-file classification and git range strings.
 */

export interface CommitRefPoint {
  hash: string
  subject?: string
  at?: number
}

export interface CommitPairSpec {
  fromHash: string
  toHash: string
  range: string
  reversed: boolean
}

export interface TurnFileSnapshot {
  turnId: string
  turnIndex: number
  files: Readonly<Record<string, string>>
}

export interface TurnFileChange {
  path: string
  status: 'added' | 'modified' | 'deleted'
}

export interface TurnPairDiff {
  fromTurnId: string
  toTurnId: string
  changes: TurnFileChange[]
}

export function buildCommitPairSpec(a: CommitRefPoint, b: CommitRefPoint): CommitPairSpec {
  const reversed = a.at !== undefined && b.at !== undefined && a.at > b.at
  const from = reversed ? b : a
  const to = reversed ? a : b
  const fromHash = from.hash.trim()
  const toHash = to.hash.trim()
  return {
    fromHash,
    toHash,
    range: `${fromHash}..${toHash}`,
    reversed
  }
}

export function compareTurnSnapshots(a: TurnFileSnapshot, b: TurnFileSnapshot): TurnPairDiff {
  const [from, to] = a.turnIndex <= b.turnIndex ? [a, b] : [b, a]
  const allPaths = new Set<string>([...Object.keys(from.files), ...Object.keys(to.files)])
  const sortedPaths = [...allPaths].toSorted((x, y) => x.localeCompare(y))

  const changes: TurnFileChange[] = []
  for (const filePath of sortedPaths) {
    const before = from.files[filePath]
    const after = to.files[filePath]
    if (before === undefined && after !== undefined) {
      changes.push({ path: filePath, status: 'added' })
    } else if (before !== undefined && after === undefined) {
      changes.push({ path: filePath, status: 'deleted' })
    } else if (before !== after) {
      changes.push({ path: filePath, status: 'modified' })
    }
  }

  return {
    fromTurnId: from.turnId,
    toTurnId: to.turnId,
    changes
  }
}
