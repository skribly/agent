/*
 * Tests the agent-written review tour: the prompt, reading the stops back and the text for a comment.
 */
import { describe, expect, it } from 'vitest'
import { MAX_DIFF, parseTour, tourPrompt, tourText } from '../src/shared/review-tour'
import type { PullRequestDetail } from '../src/shared/pull-request'

const detail = {
  number: 3,
  title: 'Add thing',
  body: 'Why',
  additions: 1,
  deletions: 0,
  files: [{ path: 'src/a.ts', additions: 1, deletions: 0 }]
} as unknown as PullRequestDetail

describe('review tour', () => {
  it('builds a read-only prompt with a cut diff', () => {
    const p = tourPrompt(detail, 'x'.repeat(MAX_DIFF + 10), 'Check tests')
    expect(p).toContain('Nie zmieniaj plików')
    expect(p).toContain('Check tests')
    expect(p).toContain('src/a.ts')
    expect(p).toContain('[… diff obcięty]')
  })
  it('reads stops with files and lines', () => {
    const stops = parseTour(
      'Intro\n1. `src/a.ts:12` — guard is missing\n2. src/b.ts: new file not in PR\n3. Run the tests',
      ['src/a.ts']
    )
    expect(stops).toEqual([
      { file: 'src/a.ts', line: 12, note: 'guard is missing', known: true },
      { file: 'src/b.ts', note: 'new file not in PR', known: false },
      { note: 'Run the tests', known: true }
    ])
  })
  it('writes the tour back as a list', () => {
    expect(
      tourText([
        { file: 'src/a.ts', line: 2, note: 'look', known: true },
        { note: 'tests', known: true }
      ])
    ).toBe('1. `src/a.ts:2` — look\n2. tests')
  })
})
