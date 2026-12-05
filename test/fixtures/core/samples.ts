/*
 * The Tracker samples that core keeps inline in its client test (test/client.test.ts of skribly/core at commit
 * 4951d1e58b5f3403e6df116a3298183ea7909d6d, lines 38 to 61), repeated here unchanged because the packed library
 * does not ship core's tests. issue.ts beside this file is core's test/fixtures/issue.ts from the same commit.
 */
export const user = { id: 1, name: 'Ada', email: 'ada@example.com', role: 'member' }
export const me = { ...user, locale: 'en', abilities: ['read'] }
export const project = {
  id: 1,
  key: 'WEB',
  name: 'WEB',
  description: null,
  repository: null,
  archived: false,
  url: 'http://tracker.test/projects/WEB/board'
}
export const meta = { types: [], priorities: [], labels: [], statuses: [], members: [] }
export const transition = { id: '1', name: 'To do', category: 'todo', current: true }
export const entry = {
  id: 1,
  issue_key: 'WEB-1',
  user: { id: 1, name: 'Ada' },
  hours: 1.5,
  activity: { id: 'review', name: 'Review' },
  comment: 'Fix',
  date: '2026-10-20',
  created_at: '2026-10-20T10:00:00+01:00'
}
export const activity = { id: 'development', name: 'Development', current: true }
