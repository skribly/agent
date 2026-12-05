/*
 * Tests for tagging a pipeline run and linking it to a task, a pull request or a session, and for finding runs from
 * those subjects.
 */
import { describe, expect, it } from 'vitest'
import { filterRuns, parseSubject, parseTags, runMatches, subjectId, subjectLabel } from '../src/shared/run-links'

describe('run links', () => {
  it('parses unique tags and a subject, including a pull request URL', () => {
    expect(parseTags('build, Review, build')).toEqual(['build', 'Review'])
    expect(parseSubject({ kind: 'task', id: ' SKR-1 ', label: ' First item ' })).toEqual({
      kind: 'task',
      id: 'SKR-1',
      label: 'First item'
    })
    expect(parseSubject({ kind: 'pull-request', id: 'https://github.com/skribly/agent/pull/184' })).toEqual({
      kind: 'pull-request',
      id: '184'
    })
    expect(parseSubject({ kind: 'session', id: '  ' })).toBeUndefined()
    expect(subjectId('pull-request', '#96')).toBe('96')
  })

  it('finds runs from a subject, a tag or a free query', () => {
    const runs = [
      { id: 'a', goal: 'Export CSV', tags: ['build'], subject: { kind: 'task' as const, id: 'SKR-1' } },
      { id: 'b', goal: 'Review copy', tags: ['docs'], subject: { kind: 'pull-request' as const, id: '184' } },
      { id: 'c', goal: 'Chat follow-up', subject: { kind: 'session' as const, id: 'chat-9' } }
    ]
    expect(filterRuns(runs, { subject: { kind: 'task', id: 'skr-1' } }).map((r) => r.id)).toEqual(['a'])
    expect(filterRuns(runs, { subject: { kind: 'pull-request', id: '#184' } }).map((r) => r.id)).toEqual(['b'])
    expect(filterRuns(runs, { tag: 'docs' }).map((r) => r.id)).toEqual(['b'])
    expect(filterRuns(runs, { query: 'chat-9' }).map((r) => r.id)).toEqual(['c'])
    expect(runMatches(runs[0], { tag: 'missing' })).toBe(false)
    expect(subjectLabel({ kind: 'pull-request', id: '184' })).toBe('#184')
  })
})
