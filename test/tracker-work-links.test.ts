/*
 * Tests the links of a task's work in Skribly Tracker on a real git repository with a bare origin, against a fake Tracker
 * reached through fetch: the branch and its commits are linked once they are pushed, oldest first and once each, a pull
 * request the app read goes to the task of the current branch, a link refused for good is not sent again while one that
 * failed for now is, and nothing is sent for a project whose session reporting is off, for a task of another tracker or
 * for work that was never pushed.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  root: '',
  files: new Map<string, unknown>(),
  meta: {} as { branch?: string; trackerId?: string }
}))

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/store', () => ({
  dataDir: () => state.root,
  getSecret: async () => 'token',
  readJson: (name: string, fallback: unknown) => state.files.get(name) ?? fallback,
  writeJson: (name: string, value: unknown) => state.files.set(name, value)
}))
vi.mock('../src/main/services/projects', () => ({
  getProject: (id: string) => ({
    id,
    name: id,
    path: path.join(state.root, 'app'),
    config: { trackerId: 'acc-1', baseBranch: 'main' }
  })
}))
vi.mock('../src/main/services/trackers', () => ({
  listAccounts: () => [{ id: 'acc-1', kind: 'skribly', name: 'Tracker', url: 'http://tracker.test', hasSecret: true }]
}))
vi.mock('../src/main/services/tasks', () => ({
  taskDir: (root: string, key: string) => path.join(root, key),
  readTaskMeta: () => ({ key: 'WEB-1', title: 'T', ...state.meta }),
  localTasks: () => [{ key: 'WEB-1', dir: state.root, branch: state.meta.branch }]
}))

import { setTrackerSessionReporting } from '../src/main/services/tracker-sessions'
import { linkTaskWork, notePullRequest } from '../src/main/services/tracker-work-links'

const sent: Array<Record<string, string>> = []
let statusOf: (body: Record<string, string>) => number

const git = (...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd: path.join(state.root, 'app'),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  }).trim()

function commit(name: string): string {
  git('commit', '--allow-empty', '-m', name)
  return git('rev-parse', 'HEAD')
}

const PR = 'https://github.com/acme/app/pull/12'
const settle = () => new Promise((resolve) => setTimeout(resolve, 200))

beforeEach(() => {
  state.root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-links-'))
  state.files.clear()
  state.meta = { branch: 'feature/WEB-1', trackerId: 'acc-1' }
  sent.length = 0
  statusOf = () => 201
  fs.mkdirSync(path.join(state.root, 'app'))
  git('init', '-b', 'main')
  git('init', '--bare', path.join(state.root, 'origin.git'))
  commit('base')
  git('remote', 'add', 'origin', path.join(state.root, 'origin.git'))
  git('push', 'origin', 'main')
  git('switch', '-c', 'feature/WEB-1')
  setTrackerSessionReporting('proj', true)
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input))
    if (pathname !== '/api/v1/issues/WEB-1/links') throw new Error(`unexpected ${pathname}`)
    const body = JSON.parse(String(init?.body)) as Record<string, string>
    sent.push(body)
    return Response.json({ data: { id: 1 } }, { status: statusOf(body) })
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  fs.rmSync(state.root, { recursive: true, force: true })
})

const publish = (): void => {
  git('push', 'origin', 'feature/WEB-1')
  git('remote', 'set-url', 'origin', 'https://me:secret@github.com/acme/app.git')
}

describe('work links of a task', () => {
  it('links the pushed branch and its commits once each', async () => {
    const [first, second] = [commit('one'), commit('two')]
    await linkTaskWork('proj', 'WEB-1')
    expect(sent).toEqual([])
    publish()
    commit('not pushed')
    await linkTaskWork('proj', 'WEB-1')
    await linkTaskWork('proj', 'WEB-1')
    const repository_url = 'https://github.com/acme/app'
    expect(sent).toEqual([
      { kind: 'branch', repository_url, branch_name: 'feature/WEB-1' },
      { kind: 'commit', repository_url, commit_sha: first },
      { kind: 'commit', repository_url, commit_sha: second }
    ])
  })

  it('tries again after a failure that can pass and not after a refusal', async () => {
    commit('one')
    publish()
    statusOf = () => 503
    await expect(linkTaskWork('proj', 'WEB-1')).rejects.toThrow('503')
    statusOf = (body) => (body['kind'] === 'branch' ? 422 : 201)
    await linkTaskWork('proj', 'WEB-1')
    await linkTaskWork('proj', 'WEB-1')
    expect(sent.map((body) => body['kind'])).toEqual(['branch', 'branch', 'commit'])
  })

  it('links the pull request of the current branch once', async () => {
    expect(notePullRequest('proj', { url: PR })).toEqual({ url: PR })
    await settle()
    notePullRequest('proj', { url: PR })
    expect(notePullRequest('proj', null)).toBeNull()
    await settle()
    expect(sent).toEqual([{ kind: 'pull_request', pull_request_url: PR }])
    git('switch', 'main')
    notePullRequest('proj', { url: `${PR}3` })
    await settle()
    expect(sent).toHaveLength(1)
  })

  it('sends nothing without the setting or for a task of another tracker', async () => {
    commit('one')
    publish()
    state.meta.trackerId = 'local'
    await linkTaskWork('proj', 'WEB-1')
    notePullRequest('proj', { url: PR })
    await settle()
    state.meta.trackerId = 'acc-1'
    setTrackerSessionReporting('proj', false)
    await linkTaskWork('proj', 'WEB-1')
    notePullRequest('proj', { url: PR })
    await settle()
    expect(sent).toEqual([])
  })
})
