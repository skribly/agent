/*
 * Pure helpers for a project that spans several repositories: the main folder
 * plus extra repos, a picker key, and grouping of changes by repository.
 */
export interface ProjectRepo {
  name: string
  path: string
}

const ROOT = '.'

export function repoNameFromPath(folder: string): string {
  const parts = folder
    .replace(/\\/g, '/')
    .split('/')
    .filter((p) => p && p !== '.')
  return parts[parts.length - 1] || 'repo'
}

export function parseRepo(raw: unknown): ProjectRepo | undefined {
  if (typeof raw === 'string') {
    const path = raw.trim()
    if (!path) return undefined
    return { name: repoNameFromPath(path), path }
  }
  if (!raw || typeof raw !== 'object') return undefined
  const row = raw as { name?: unknown; path?: unknown }
  if (typeof row.path !== 'string' || !row.path.trim()) return undefined
  const path = row.path.trim()
  const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : repoNameFromPath(path)
  return { name, path }
}

export function parseRepos(raw: unknown): ProjectRepo[] {
  if (!Array.isArray(raw)) return []
  const out: ProjectRepo[] = []
  const seen = new Set<string>()
  for (const row of raw) {
    const repo = parseRepo(row)
    if (!repo) continue
    const key = repo.path.replace(/\\/g, '/')
    if (key === ROOT || seen.has(key)) continue
    seen.add(key)
    out.push(repo)
  }
  return out
}

export function mainRepo(projectPath: string, projectName?: string): ProjectRepo {
  return { name: projectName?.trim() || repoNameFromPath(projectPath), path: ROOT }
}

export function allRepos(projectPath: string, repos: unknown, projectName?: string): ProjectRepo[] {
  return [mainRepo(projectPath, projectName), ...parseRepos(repos)]
}

export function repoKey(repo: ProjectRepo): string {
  return repo.path.replace(/\\/g, '/') || ROOT
}

export function findRepo(repos: ProjectRepo[], key?: string): ProjectRepo {
  if (!repos.length) return { name: 'repo', path: ROOT }
  if (!key) return repos[0]
  const want = key.replace(/\\/g, '/')
  return repos.find((r) => repoKey(r) === want || r.name === key) || repos[0]
}

export function groupFilesByRepo<T extends { repo?: string }>(
  files: T[],
  repos: ProjectRepo[]
): Array<{ repo: ProjectRepo; files: T[] }> {
  const groups: Array<{ repo: ProjectRepo; files: T[] }> = repos.map((repo) => ({ repo, files: [] }))
  const fallback = groups[0]
  for (const file of files) {
    const group =
      (file.repo ? groups.find((g) => repoKey(g.repo) === file.repo || g.repo.name === file.repo) : undefined) ||
      fallback
    if (group) group.files.push(file)
  }
  return groups.filter((g) => g.files.length)
}
