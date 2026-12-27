/*
 * The merge request address of shared/merge-request.ts: remotes in the four common shapes, the forge, the split of the
 * draft into a title and a description, GitHub and GitLab addresses, a description that is too long for an address and
 * the refusal of unknown hosts and of branch names that could be read as a flag.
 */
import { describe, expect, it } from 'vitest'
import {
  forgeOf,
  mergeRequestLink,
  mrNumber,
  mrUrl,
  parseRemote,
  repositoryUrl,
  splitDraft
} from '../src/shared/merge-request'

describe('parseRemote', () => {
  it('reads https, scp-like and ssh remotes and drops credentials and the .git suffix', () => {
    expect(parseRemote('https://github.com/skribly/agent.git')).toEqual({ host: 'github.com', path: 'skribly/agent' })
    expect(parseRemote('git@github.com:skribly/agent.git')).toEqual({ host: 'github.com', path: 'skribly/agent' })
    expect(parseRemote('ssh://git@gitlab.com:2222/group/sub/repo.git')).toEqual({
      host: 'gitlab.com',
      path: 'group/sub/repo'
    })
    expect(parseRemote('https://user:secret@gitlab.com/g/r')).toEqual({ host: 'gitlab.com', path: 'g/r' })
  })
  it('refuses what is not a remote', () => {
    expect(parseRemote('')).toBeUndefined()
    expect(parseRemote('/local/path/repo')).toBeUndefined()
    expect(parseRemote('https://github.com/only-owner')).toBeUndefined()
  })
})

describe('repositoryUrl', () => {
  it.each([
    ['git@github.com:acme/app.git', 'https://github.com/acme/app'],
    ['ssh://git@git.example.com:2222/acme/app.git', 'https://git.example.com/acme/app'],
    ['https://user:secret@git.example.com/acme/app.git/', 'https://git.example.com/acme/app'],
    ['http://localhost:3000/acme/app', 'http://localhost:3000/acme/app'],
    ['/srv/git/app.git', undefined],
    ['file:///srv/git/app.git', undefined],
    ['C:\\\\repos\\\\app', undefined],
    ['', undefined]
  ])('reads %s', (remote, url) => {
    expect(repositoryUrl(remote)).toBe(url)
  })
})

describe('forgeOf', () => {
  it('knows GitHub and GitLab, also self-hosted names, and nothing else', () => {
    expect(forgeOf('github.com')).toBe('github')
    expect(forgeOf('gitlab.com')).toBe('gitlab')
    expect(forgeOf('gitlab.example.org')).toBe('gitlab')
    expect(forgeOf('code.gitlab.example.org')).toBe('gitlab')
    expect(forgeOf('bitbucket.org')).toBeUndefined()
  })
})

describe('splitDraft', () => {
  it('takes the first line as the title and the rest as the description', () => {
    expect(splitDraft('# Fix the list\n\nBody line.\n\n- one')).toEqual({
      title: 'Fix the list',
      description: 'Body line.\n\n- one'
    })
    expect(splitDraft('Tytuł: Ulubione\nOpis')).toEqual({ title: 'Ulubione', description: 'Opis' })
    expect(splitDraft('  \n')).toEqual({ title: '', description: '' })
  })
})

describe('mergeRequestLink', () => {
  const remote = 'git@github.com:skribly/agent.git'
  it('builds a GitHub compare address with the title and the body', () => {
    const link = mergeRequestLink({ remote, branch: 'feature/X-1-list', base: 'develop', draft: '# A & B\n\nText' })
    expect(link?.forge).toBe('github')
    expect(link?.url).toBe(
      'https://github.com/skribly/agent/compare/develop...feature/X-1-list?expand=1&title=A%20%26%20B&body=Text'
    )
  })
  it('builds a GitLab new merge request address', () => {
    const link = mergeRequestLink({
      remote: 'https://gitlab.com/g/r.git',
      branch: 'feature/X-1',
      base: 'main',
      draft: 'Title\nBody'
    })
    expect(link?.url).toBe(
      'https://gitlab.com/g/r/-/merge_requests/new?merge_request[source_branch]=feature%2FX-1&merge_request[target_branch]=main&merge_request[title]=Title&merge_request[description]=Body'
    )
  })
  it('leaves the description out when the address would be too long', () => {
    const link = mergeRequestLink({ remote, branch: 'b', draft: `T\n${'x'.repeat(9000)}` })
    expect(link?.descriptionIncluded).toBe(false)
    expect(link?.url.length).toBeLessThan(500)
  })
  it('refuses an unknown host and a branch that looks like a flag', () => {
    expect(mergeRequestLink({ remote: 'git@bitbucket.org:a/b.git', branch: 'b' })).toBeUndefined()
    expect(mergeRequestLink({ remote, branch: '--upload-pack=x' })).toBeUndefined()
  })
})

describe('mrUrl', () => {
  it('reads a GitHub or GitLab request URL from command output', () => {
    expect(mrUrl('Opened https://github.com/skribly/agent/pull/202\n', 'github')).toBe(
      'https://github.com/skribly/agent/pull/202'
    )
    expect(mrUrl('https://gitlab.com/g/r/-/merge_requests/12', 'gitlab')).toBe(
      'https://gitlab.com/g/r/-/merge_requests/12'
    )
    expect(mrNumber('https://gitlab.com/g/r/-/merge_requests/12')).toBe('12')
  })
})
