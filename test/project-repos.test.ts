/*
 * Tests of a project that spans several repositories: the main folder plus
 * extra repos, a picker key, and grouping of changes by repository.
 */
import { describe, expect, it } from 'vitest'
import {
  allRepos,
  findRepo,
  groupFilesByRepo,
  parseRepos,
  repoKey,
  repoNameFromPath
} from '../src/shared/project-repos'

describe('project repos', () => {
  it('parses extra repos and always includes the main folder', () => {
    expect(repoNameFromPath('/work/board')).toBe('board')
    const repos = allRepos('/work/app', [{ name: 'api', path: '../api' }, '  ', { path: '../api' }], 'app')
    expect(repos.map((r) => r.name)).toEqual(['app', 'api'])
    expect(parseRepos('nope')).toEqual([])
    expect(repoKey(repos[0])).toBe('.')
    expect(findRepo(repos, '../api').name).toBe('api')
    expect(findRepo(repos, 'missing').name).toBe('app')
  })

  it('groups changes by the repository they belong to', () => {
    const repos = allRepos('/work/app', [{ name: 'api', path: '../api' }], 'app')
    const groups = groupFilesByRepo(
      [{ path: 'src/a.ts', repo: '.' }, { path: 'src/b.ts', repo: '../api' }, { path: 'src/c.ts' }],
      repos
    )
    expect(groups.map((g) => [g.repo.name, g.files.map((f) => f.path)])).toEqual([
      ['app', ['src/a.ts', 'src/c.ts']],
      ['api', ['src/b.ts']]
    ])
  })
})
