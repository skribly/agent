/*
 * Verifies side-by-side comparison of two agent sessions or models including
 * file overlap, token and cost deltas, winners, and Markdown report rendering.
 */

import { describe, expect, it } from 'vitest'
import {
  compareSessionsSideBySide,
  formatSessionComparisonMarkdown,
  type ComparableSession
} from '../src/shared/session-compare'

const leftSession: ComparableSession = {
  id: 's1',
  title: 'Auth fix (Sonnet)',
  model: 'claude-sonnet-4',
  status: 'finished',
  durationMs: 12_000,
  inputTokens: 4_000,
  outputTokens: 1_200,
  costUsd: 0.045,
  filesChanged: ['src/auth.ts', 'test/auth.test.ts']
}

const rightSession: ComparableSession = {
  id: 's2',
  title: 'Auth fix (Gemini)',
  model: 'gemini-2.5-pro',
  status: 'finished',
  durationMs: 9_000,
  inputTokens: 5_000,
  outputTokens: 1_500,
  costUsd: 0.03,
  filesChanged: ['src/auth.ts', 'src/session.ts']
}

describe('session-compare', () => {
  it('computes shared and unique files along with speed and cost winners', () => {
    const cmp = compareSessionsSideBySide(leftSession, rightSession)

    expect(cmp.sharedFiles).toEqual(['src/auth.ts'])
    expect(cmp.onlyLeftFiles).toEqual(['test/auth.test.ts'])
    expect(cmp.onlyRightFiles).toEqual(['src/session.ts'])
    expect(cmp.totalTokensLeft).toBe(5_200)
    expect(cmp.totalTokensRight).toBe(6_500)
    expect(cmp.tokenDelta).toBe(1_300)
    expect(cmp.cheaper).toBe('right')
    expect(cmp.faster).toBe('right')
  })

  it('renders a readable Markdown comparison table', () => {
    const cmp = compareSessionsSideBySide(leftSession, rightSession)
    const md = formatSessionComparisonMarkdown(cmp)

    expect(md).toContain('# Comparison: claude-sonnet-4 vs gemini-2.5-pro')
    expect(md).toContain('Shared files (1): src/auth.ts')
    expect(md).toContain('$0.0450')
    expect(md).toContain('$0.0300')
  })
})
