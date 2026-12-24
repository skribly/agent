/*
 * Reads the answers of the GitHub Actions API about the build artifacts of a pull request: where the pull request
 * lives, the workflow runs of its last commit and the files each run left. Every field is checked and an entry
 * without a number or a name is dropped. The address of an artifact is built here from checked parts, never copied
 * from the answer. Nothing here talks to the network.
 */
export interface PrArtifact {
  id: number
  name: string
  size: number
  expired: boolean
  expiresAt?: string
  workflow: string
  url: string
}

export interface ArtifactSource {
  host: string
  repo: string
  sha: string
}

export interface ArtifactRun {
  id: number
  name: string
}

const PR_URL = /^https:\/\/([\w.-]+)\/([\w.-]+\/[\w.-]+)\/pull\/\d+$/
const SHA = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {}

const list = (value: unknown, key: string): Record<string, unknown>[] => {
  const rows = record(value)[key]
  return Array.isArray(rows) ? rows.map(record) : []
}

const id = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined

export function parseArtifactSource(value: unknown): ArtifactSource | undefined {
  const { url, headRefOid } = record(value)
  const at = typeof url === 'string' ? PR_URL.exec(url) : null
  if (!at?.[1] || !at[2] || typeof headRefOid !== 'string' || !SHA.test(headRefOid)) return undefined
  return { host: at[1], repo: at[2], sha: headRefOid }
}

export function parseArtifactRuns(value: unknown): ArtifactRun[] {
  return list(value, 'workflow_runs').flatMap((row) => {
    const run = id(row.id)
    return run ? [{ id: run, name: typeof row.name === 'string' ? row.name : '' }] : []
  })
}

export function parseArtifacts(value: unknown, source: ArtifactSource, run: ArtifactRun): PrArtifact[] {
  return list(value, 'artifacts').flatMap((row) => {
    const artifact = id(row.id)
    if (!artifact || typeof row.name !== 'string' || !row.name) return []
    return [
      {
        id: artifact,
        name: row.name,
        size: typeof row.size_in_bytes === 'number' && row.size_in_bytes > 0 ? row.size_in_bytes : 0,
        expired: row.expired === true,
        ...(typeof row.expires_at === 'string' ? { expiresAt: row.expires_at } : {}),
        workflow: run.name,
        url: `https://${source.host}/${source.repo}/actions/runs/${run.id}/artifacts/${artifact}`
      }
    ]
  })
}
