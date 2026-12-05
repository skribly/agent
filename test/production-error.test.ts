/*
 * Tests for ranking a suspected commit range from a grouped production error, and for the draft pull request text
 * that must stay a draft.
 */
import { describe, expect, it } from 'vitest'
import { draftPrBody, filesFromStack, parseProductionError, suggestCommitRange } from '../src/shared/production-error'

describe('production error range', () => {
  it('parses a pasted report and files from a stack', () => {
    const error = parseProductionError(
      'TypeError: Cannot read properties of undefined\n    at start (src/main/start.ts:12:4)'
    )
    expect(error?.title).toMatch(/TypeError/)
    expect(filesFromStack(error?.stack || '')).toEqual(['src/main/start.ts'])
  })

  it('ranks commits near the first seen time, matching stack files and words, and keeps the PR a draft', () => {
    const error = parseProductionError({
      title: 'TypeError: Cannot read properties of undefined',
      message: 'start crashed in checkout',
      firstSeen: '2026-11-20T12:00:00.000Z',
      stack: 'Error\n    at checkout (src/main/git.ts:40:2)'
    })
    expect(error).toBeTruthy()
    const range = suggestCommitRange(
      [
        {
          hash: 'aaa1111',
          subject: 'refactor checkout flow',
          date: '2026-11-19T10:00:00.000Z',
          author: 'Ada',
          files: ['src/main/git.ts']
        },
        {
          hash: 'bbb2222',
          subject: 'docs typo',
          date: '2026-11-19T11:00:00.000Z',
          author: 'Ada',
          files: ['README.md']
        },
        {
          hash: 'ccc3333',
          subject: 'old work',
          date: '2026-10-01T10:00:00.000Z',
          author: 'Ada',
          files: ['src/main/git.ts']
        }
      ],
      error as NonNullable<typeof error>
    )
    expect(range.commits[0]?.hash).toBe('aaa1111')
    expect(range.commits.some((c) => c.hash === 'bbb2222')).toBe(false)
    if (!error) throw new Error('expected a parsed error')
    const body = draftPrBody(error, range)
    expect(body).toMatch(/draft/i)
    expect(body).toMatch(/nothing merges without review/i)
  })
})
