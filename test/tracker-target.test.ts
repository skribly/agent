/*
 * Tests which tracker the session of a task may talk to: the one the project uses now, and only when the task itself came
 * from that same account. A task of another account, of no known account, or without a folder has none, because its key
 * could name somebody else's issue there. The switch for reporting is still needed.
 */
import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ project: 'acc-1', meta: undefined as undefined | { trackerId?: string } }))

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/store', () => ({ getSecret: async (name: string) => `secret of ${name}` }))
vi.mock('../src/main/services/projects', () => ({
  getProject: (id: string) => ({ id, path: '/app', config: { trackerId: state.project } })
}))
vi.mock('../src/main/services/trackers', () => ({
  listAccounts: () => ['acc-1', 'acc-2'].map((id) => ({ id, kind: 'skribly', name: id, url: `http://${id}.test` }))
}))
vi.mock('../src/main/services/tasks', () => ({
  taskDir: (root: string, key: string) => `${root}/${key}`,
  readTaskMeta: () => state.meta
}))

import { trackerTarget } from '../src/main/services/tracker-target'
import { setTrackerSessionReporting } from '../src/main/services/tracker-sessions'

beforeEach(() => {
  setTrackerSessionReporting('proj', true)
  Object.assign(state, { project: 'acc-1', meta: { trackerId: 'acc-1' } })
})

it('talks to the tracker the task came from', async () => {
  expect(await trackerTarget('proj', 'WEB-1')).toMatchObject({ account: 'acc-1', baseUrl: 'http://acc-1.test' })
})

it('has no tracker for a task of another account', async () => {
  state.project = 'acc-2'
  expect(await trackerTarget('proj', 'WEB-1')).toBeUndefined()
})

it.each([[undefined], [{}], [{ trackerId: 'local' }]])('has no tracker for %j', async (meta) => {
  state.meta = meta
  expect(await trackerTarget('proj', 'WEB-1')).toBeUndefined()
})

it('has no tracker while the reporting is off', async () => {
  setTrackerSessionReporting('proj', false)
  expect(await trackerTarget('proj', 'WEB-1')).toBeUndefined()
})
