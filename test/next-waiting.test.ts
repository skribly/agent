/*
 * Tests of picking the next session that waits for the person: blocked and finished sessions count, parked ones and
 * the session the message came from are skipped, and the search wraps around.
 */
import { describe, expect, it } from 'vitest'
import { nextWaitingSession } from '../src/shared/next-waiting'

const none = () => false

describe('nextWaitingSession', () => {
  const list = [
    { id: 'a', status: 'blocked' },
    { id: 'b', status: 'working' },
    { id: 'c', status: 'done' },
    { id: 'd', status: 'blocked' }
  ]

  it('takes the first waiting session when the current one does not wait', () => {
    expect(nextWaitingSession(list, none, 'b')).toBe('a')
    expect(nextWaitingSession(list, none, undefined)).toBe('a')
  })

  it('takes the next one after the current waiting session and wraps around', () => {
    expect(nextWaitingSession(list, none, 'a')).toBe('c')
    expect(nextWaitingSession(list, none, 'd')).toBe('a')
  })

  it('skips parked sessions', () => {
    expect(nextWaitingSession(list, (id) => id === 'a', 'b')).toBe('c')
  })

  it('finds nothing when no other session waits', () => {
    expect(nextWaitingSession([{ id: 'a', status: 'done' }], none, 'a')).toBeUndefined()
    expect(nextWaitingSession([{ id: 'b', status: 'working' }], none, undefined)).toBeUndefined()
  })
})
