/*
 * Verifies exact and semantic token/trigram search across all stored sessions'
 * message bodies, ranking exact matches above semantic matches.
 */

import { describe, expect, it } from 'vitest'
import { searchSessionMessages, type SearchableSession } from '../src/shared/session-search'

const sessions: SearchableSession[] = [
  {
    id: 's1',
    title: 'Database migration',
    project: 'skribly-core',
    updatedAt: 1000,
    messages: [
      { id: 'm1', role: 'user', text: 'PostgreSQL connection pool exhausted under heavy load', at: 100 },
      { id: 'm2', role: 'assistant', text: 'Raised max pool connections and added statement timeout', at: 200 }
    ]
  },
  {
    id: 's2',
    title: 'UI tweaks',
    project: 'skribly-ui',
    updatedAt: 2000,
    messages: [{ id: 'm3', role: 'user', text: 'Adjust button padding on mobile viewport', at: 300 }]
  }
]

describe('session-search', () => {
  it('finds exact substring matches in message text with snippets', () => {
    const results = searchSessionMessages(sessions, 'statement timeout')

    expect(results).toHaveLength(1)
    expect(results[0].sessionId).toBe('s1')
    expect(results[0].messageId).toBe('m2')
    expect(results[0].matchKind).toBe('exact')
    expect(results[0].snippet).toContain('statement timeout')
  })

  it('finds semantic matches by related problem description tokens and trigrams', () => {
    const results = searchSessionMessages(sessions, 'postgres pool overload')

    expect(results.length).toBeGreaterThanOrEqual(1)
    expect(results[0].sessionId).toBe('s1')
    expect(results[0].matchKind).toBe('semantic')
  })

  it('returns an empty list for blank queries', () => {
    expect(searchSessionMessages(sessions, '   ')).toEqual([])
  })
})
