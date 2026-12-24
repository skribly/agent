/*
 * The files one commit changed, for the git history: the shape the interface shows and the parser of
 * `git diff-tree --name-status -z`, where a rename or a copy carries two paths. Pure, no Node and no Electron.
 */
import type { GitFile } from './types'

export interface CommitFile {
  path: string
  from?: string
  kind: Extract<GitFile['kind'], 'added' | 'modified' | 'deleted' | 'renamed'>
}

export interface CommitFiles {
  files: CommitFile[]
  more: number
}

export interface CommitDiff {
  original: string
  modified: string
  language: string
  binary?: boolean
}

export const COMMIT_FILE_LIMIT = 500

const KINDS: Record<string, CommitFile['kind']> = { A: 'added', C: 'added', D: 'deleted', R: 'renamed' }

export const isCommitHash = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{7,64}$/.test(value)

export function parseNameStatus(text: string, limit = COMMIT_FILE_LIMIT): CommitFiles {
  const parts = text.split('\0')
  const files: CommitFile[] = []
  let total = 0
  for (let i = 0; i < parts.length - 1;) {
    const letter = parts[i][0]
    const pair = letter === 'R' || letter === 'C'
    const path = parts[i + (pair ? 2 : 1)]
    if (!path) break
    if (total < limit) files.push({ path, ...(pair ? { from: parts[i + 1] } : {}), kind: KINDS[letter] ?? 'modified' })
    total += 1
    i += pair ? 3 : 2
  }
  return { files, more: total - files.length }
}
