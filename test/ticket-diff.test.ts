/*
 * Tests the pure ticket comparison: what changed since a snapshot, own changes skipped, and the separate "seen up to"
 * markers of the app and the agent.
 */
import { describe, expect, it } from 'vitest'
import type { Task, TaskComment } from '../src/shared/types'
import { must } from './helpers/must'
import { diffTicket, hashText, isMe, markerOf, newSince, snapshotOf } from '../src/shared/ticket-diff'

const comment = (author: string, date: string, body = 'text'): TaskComment => ({ author, date, body })

const task = (over: Partial<Task> = {}): Task => ({
  key: 'A-1',
  trackerId: 't',
  trackerKind: 'jira',
  title: 'T',
  status: 'Open',
  url: 'u',
  updated: '2026-01-01T10:00:00Z',
  labels: [],
  description: 'Body',
  comments: [comment('Anna', '2026-01-01T09:00:00Z', 'first')],
  ...over
})

describe('hashText', () => {
  it('is stable and tells texts apart', () => {
    expect(hashText('a')).toBe(hashText('a'))
    expect(hashText('a')).not.toBe(hashText('b'))
    expect(hashText('')).toMatch(/-0$/)
  })
})

describe('isMe', () => {
  it('ignores case, spacing and accents', () => {
    expect(isMe('  jan  KOWALSKI', ['Jan Kowalski'])).toBe(true)
    expect(isMe('Łukasz', ['Lukasz'])).toBe(true)
    expect(isMe('Anna', ['Jan Kowalski'])).toBe(false)
    expect(isMe('', [''])).toBe(false)
  })
})

describe('diffTicket', () => {
  const prev = snapshotOf(task())
  it('reports nothing for the same ticket and for no snapshot', () => {
    expect(diffTicket(prev, task()).changed).toBe(false)
    expect(diffTicket(undefined, task()).changed).toBe(false)
  })
  it('finds new comments', () => {
    const next = task({ comments: [...must(task().comments), comment('Piotr', '2026-01-02T09:00:00Z', 'second')] })
    const d = diffTicket(prev, next)
    expect(d.newComments.map((c) => c.body)).toEqual(['second'])
    expect(d.changed).toBe(true)
  })
  it('skips comments written by me', () => {
    const next = task({ comments: [...must(task().comments), comment('Jan Kowalski', '2026-01-02T09:00:00Z')] })
    expect(diffTicket(prev, next, ['jan kowalski']).changed).toBe(false)
    expect(diffTicket(prev, next, []).changed).toBe(true)
  })
  it('finds an edited comment, a changed description and a changed status', () => {
    const d = diffTicket(
      prev,
      task({ description: 'Other', status: 'Done', comments: [comment('Anna', '2026-01-01T09:00:00Z', 'edited')] })
    )
    expect(d.editedComments).toHaveLength(1)
    expect(d.descriptionChanged).toBe(true)
    expect(d.statusChanged).toEqual({ from: 'Open', to: 'Done' })
  })
  it('compares only status and the update time when one side has no detail', () => {
    const light = snapshotOf(task({ description: undefined, comments: undefined }))
    expect(diffTicket(light, task({ updated: '2026-01-03T00:00:00Z' })).changed).toBe(true)
    expect(diffTicket(light, task()).changed).toBe(false)
    expect(diffTicket(light, task({ status: 'Done' })).statusChanged?.to).toBe('Done')
  })
})

describe('newSince', () => {
  const base = task({
    comments: [
      comment('Anna', '2026-01-01T09:00:00Z', 'one'),
      comment('Piotr', '2026-01-02T09:00:00Z', 'two'),
      comment('Jan Kowalski', '2026-01-03T09:00:00Z', 'mine'),
      comment('Anna', '2026-01-04T09:00:00Z', 'three')
    ]
  })
  it('returns only comments after the marker and none of mine', () => {
    const marker = markerOf(snapshotOf(task({ comments: [comment('Anna', '2026-01-01T09:00:00Z')] })))
    const n = newSince(marker, base, ['Jan Kowalski'])
    expect(n.comments.map((c) => c.body)).toEqual(['two', 'three'])
    expect(n.descriptionChanged).toBe(false)
    expect(n.any).toBe(true)
  })
  it('flags a changed description and status', () => {
    const marker = markerOf(snapshotOf(base))
    const n = newSince(marker, { ...base, description: 'New text', status: 'Done' })
    expect(n.descriptionChanged).toBe(true)
    expect(n.statusChanged).toEqual({ from: 'Open', to: 'Done' })
    expect(n.comments).toEqual([])
  })
  it('has nothing without a marker and nothing when seen up to the end', () => {
    expect(newSince(undefined, base).any).toBe(false)
    expect(newSince(markerOf(snapshotOf(base)), base).any).toBe(false)
  })
  it('keeps the two readers apart', () => {
    const t1 = task({ comments: [comment('Anna', '2026-01-01T09:00:00Z')] })
    const t2 = task({ comments: [...must(t1.comments), comment('Piotr', '2026-01-02T09:00:00Z', 'x')] })
    const agent = markerOf(snapshotOf(t1))
    let app = markerOf(snapshotOf(t1))
    app = markerOf(snapshotOf(t2))
    expect(newSince(app, t2).any).toBe(false)
    expect(newSince(agent, t2).comments.map((c) => c.body)).toEqual(['x'])
  })
})
