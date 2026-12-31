/*
 * Compares two agent sessions or model runs side by side, reporting file overlap,
 * unique edits, token and cost deltas, duration differences, and Markdown tables.
 */

export interface ComparableSession {
  id: string
  title: string
  model: string
  status: 'finished' | 'running' | 'waiting' | 'failed' | 'cancelled'
  durationMs: number
  inputTokens: number
  outputTokens: number
  costUsd: number
  filesChanged: readonly string[]
  finalAnswer?: string
}

export interface SessionComparison {
  left: ComparableSession
  right: ComparableSession
  sharedFiles: string[]
  onlyLeftFiles: string[]
  onlyRightFiles: string[]
  durationDeltaMs: number
  totalTokensLeft: number
  totalTokensRight: number
  tokenDelta: number
  costDeltaUsd: number
  cheaper: 'left' | 'right' | 'tie'
  faster: 'left' | 'right' | 'tie'
}

function normaliseFiles(files: readonly string[]): string[] {
  const set = new Set<string>()
  for (const file of files) {
    const clean = file.trim().replace(/\\/g, '/')
    if (clean) set.add(clean)
  }
  return [...set].toSorted((a, b) => a.localeCompare(b))
}

export function compareSessionsSideBySide(left: ComparableSession, right: ComparableSession): SessionComparison {
  const leftFiles = normaliseFiles(left.filesChanged)
  const rightFiles = normaliseFiles(right.filesChanged)
  const rightSet = new Set(rightFiles)
  const leftSet = new Set(leftFiles)

  const sharedFiles: string[] = []
  const onlyLeftFiles: string[] = []
  const onlyRightFiles: string[] = []

  for (const file of leftFiles) {
    if (rightSet.has(file)) sharedFiles.push(file)
    else onlyLeftFiles.push(file)
  }
  for (const file of rightFiles) {
    if (!leftSet.has(file)) onlyRightFiles.push(file)
  }

  const totalTokensLeft = Math.max(0, left.inputTokens) + Math.max(0, left.outputTokens)
  const totalTokensRight = Math.max(0, right.inputTokens) + Math.max(0, right.outputTokens)
  const costDeltaUsd = Number((right.costUsd - left.costUsd).toFixed(6))
  const durationDeltaMs = right.durationMs - left.durationMs

  const cheaper: 'left' | 'right' | 'tie' = Math.abs(costDeltaUsd) < 1e-6 ? 'tie' : costDeltaUsd > 0 ? 'left' : 'right'
  const faster: 'left' | 'right' | 'tie' = durationDeltaMs === 0 ? 'tie' : durationDeltaMs > 0 ? 'left' : 'right'

  return {
    left,
    right,
    sharedFiles,
    onlyLeftFiles,
    onlyRightFiles,
    durationDeltaMs,
    totalTokensLeft,
    totalTokensRight,
    tokenDelta: totalTokensRight - totalTokensLeft,
    costDeltaUsd,
    cheaper,
    faster
  }
}

export function formatSessionComparisonMarkdown(comparison: SessionComparison): string {
  const lines = [
    `# Comparison: ${comparison.left.model} vs ${comparison.right.model}`,
    '',
    '| Metric | Left | Right |',
    '| --- | --- | --- |',
    `| Session | ${comparison.left.title} | ${comparison.right.title} |`,
    `| Status | ${comparison.left.status} | ${comparison.right.status} |`,
    `| Duration (ms) | ${comparison.left.durationMs} | ${comparison.right.durationMs} |`,
    `| Tokens | ${comparison.totalTokensLeft} | ${comparison.totalTokensRight} |`,
    `| Cost (USD) | $${comparison.left.costUsd.toFixed(4)} | $${comparison.right.costUsd.toFixed(4)} |`,
    `| Files changed | ${comparison.sharedFiles.length + comparison.onlyLeftFiles.length} | ${comparison.sharedFiles.length + comparison.onlyRightFiles.length} |`,
    '',
    `Shared files (${comparison.sharedFiles.length}): ${comparison.sharedFiles.join(', ') || 'none'}`,
    `Only left (${comparison.onlyLeftFiles.length}): ${comparison.onlyLeftFiles.join(', ') || 'none'}`,
    `Only right (${comparison.onlyRightFiles.length}): ${comparison.onlyRightFiles.join(', ') || 'none'}`
  ]
  return lines.join('\n')
}
