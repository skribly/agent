/*
 * Sample Tracker payloads (issue, full issue, comment, attachment and an issue
 * page) shared by the client and webhook tests.
 */
export const issue = {
  id: 13,
  key: 'AGENT-1',
  number: 1,
  title: 'Skribly Tracker as the default tracker',
  description: 'Add a `skribly` TrackerClient',
  type: { id: 'feature', name: 'Feature' },
  status: { id: 6, name: 'In progress', category: 'in_progress' },
  priority: { id: 'urgent', name: 'Urgent' },
  labels: ['trackers'],
  assignee: { id: 1, name: 'Ada', email: 'ada@example.com' },
  reporter: { id: 1, name: 'Ada', email: 'ada@example.com' },
  project: { id: 2, key: 'AGENT', name: 'Skribly Agent' },
  parent: null,
  subtasks: [{ key: 'AGENT-4', title: 'Adapter', status: 'To do' }],
  estimate_hours: 8,
  spent_hours: 1.5,
  due_date: '2026-11-03',
  url: 'http://localhost:8100/issues/AGENT-1',
  created_at: '2026-10-03T09:12:00+01:00',
  updated_at: '2026-10-29T20:10:36+01:00',
  closed_at: null
}

export const comment = {
  id: 6,
  author: { id: 5, name: 'Skribly Agent' },
  body: 'Started on the adapter.',
  created_at: '2026-10-03T09:12:00+01:00',
  updated_at: '2026-10-03T09:12:00+01:00'
}

export const attachment = {
  id: 3,
  name: 'screen.png',
  size: 48213,
  type: 'image/png',
  url: 'http://localhost:8100/api/v1/attachments/3'
}

export const fullIssue = { ...issue, comments: [comment], attachments: [attachment] }

export const issuePage = {
  data: [issue],
  links: {
    first: 'http://localhost:8100/api/v1/issues?page=1',
    last: 'http://localhost:8100/api/v1/issues?page=2',
    prev: null,
    next: 'http://localhost:8100/api/v1/issues?page=2'
  },
  meta: {
    current_page: 1,
    from: 1,
    last_page: 2,
    links: [{ url: null, label: '&laquo; Previous', page: null, active: false }],
    path: 'http://localhost:8100/api/v1/issues',
    per_page: 25,
    to: 25,
    total: 26
  }
}
