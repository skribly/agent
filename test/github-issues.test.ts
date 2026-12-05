/*
 * Tests of parsing GitHub issues from the GitHub CLI: a list, a single issue
 * with comments, and the prompt that links an issue to a chat session.
 */
import { describe, expect, it } from 'vitest'
import {
  issueSessionPrompt,
  parseIssue,
  parseIssueComment,
  parseIssueLink,
  parseIssueList
} from '../src/shared/github-issues'

const row = {
  number: 12,
  title: 'Login fails',
  state: 'OPEN',
  url: 'https://github.com/skribly/agent/issues/12',
  author: { login: 'ada' },
  labels: [{ name: 'bug' }, 'ui'],
  body: 'Steps to reproduce.',
  comments: [{ author: { login: 'bev' }, body: 'Same here.', createdAt: '2026-11-28T10:00:00Z' }]
}

describe('github issues', () => {
  it('parses a list and a single issue with comments', () => {
    const issue = parseIssue(row)
    expect(issue).toMatchObject({
      number: 12,
      title: 'Login fails',
      state: 'OPEN',
      author: 'ada',
      labels: ['bug', 'ui'],
      body: 'Steps to reproduce.'
    })
    expect(issue?.comments).toEqual([{ author: 'bev', body: 'Same here.', createdAt: '2026-11-28T10:00:00Z' }])
    expect(parseIssueList([row, { ...row, number: 12 }, 'x'])).toHaveLength(1)
    expect(parseIssue({ ...row, url: 'https://example.com/other' })).toBeUndefined()
    expect(parseIssueComment({ body: '  ' })).toBeUndefined()
  })

  it('builds the session prompt and a persisted link', () => {
    const link = parseIssueLink({ number: 12, title: 'Login fails', url: row.url })
    expect(link).toEqual({ number: 12, title: 'Login fails', url: row.url })
    expect(link ? issueSessionPrompt(link) : undefined).toBe(`Zgłoszenie #12: Login fails\n${row.url}`)
    expect(parseIssueLink({ number: 0, title: 'x', url: row.url })).toBeUndefined()
  })
})
