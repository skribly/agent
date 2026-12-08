/*
 * Tests of the per-task token view: tokens by model, the conversation size taken from the newest message, the advice
 * to start fresh (large after a break, or very long), and linking a session to a task by the folder it ran in.
 */
import { describe, expect, it } from 'vitest'
import {
  BREAK_MINUTES,
  CONTEXT_LARGE,
  CONTEXT_VERY_LONG,
  MANY_MESSAGES,
  adviseFreshFor,
  buildTaskTokens,
  contextOf,
  sumCounts
} from '../src/shared/task-tokens'
import { insideDir, linkSession } from '../src/shared/recent-work'

const counts = (input: number, output = 0, cacheWrite = 0, cacheRead = 0) => ({ input, output, cacheWrite, cacheRead })
const NOW = new Date('2026-11-16T12:00:00').getTime()
const MIN = 60_000

describe('contextOf and sumCounts', () => {
  it('counts the context without the output and the total with it', () => {
    expect(contextOf(counts(10, 500, 20, 300))).toBe(330)
    expect(sumCounts(counts(10, 500, 20, 300))).toBe(830)
  })
})

describe('adviseFreshFor', () => {
  it('advises fresh for a large context after a break', () => {
    const ended = NOW - (BREAK_MINUTES + 1) * MIN
    expect(adviseFreshFor({ context: CONTEXT_LARGE, messages: 10, endedAt: ended }, NOW)).toBe('large-after-break')
    expect(adviseFreshFor({ context: CONTEXT_LARGE, messages: 10, endedAt: NOW - 5 * MIN }, NOW)).toBeUndefined()
    expect(adviseFreshFor({ context: CONTEXT_LARGE - 1, messages: 10, endedAt: ended }, NOW)).toBeUndefined()
  })
  it('advises fresh for a very long conversation whatever the break', () => {
    expect(adviseFreshFor({ context: CONTEXT_VERY_LONG, messages: 5, endedAt: NOW }, NOW)).toBe('very-long')
    expect(adviseFreshFor({ context: 1000, messages: MANY_MESSAGES, endedAt: NOW }, NOW)).toBe('very-long')
  })
})

describe('buildTaskTokens', () => {
  const base = { agent: 'claude' as const, title: 't' }
  it('lists sessions newest first with tokens by model and advises on the newest', () => {
    const result = buildTaskTokens(
      [
        { ...base, id: 'old', startedAt: 1, endedAt: NOW - 3 * 3_600_000, totals: counts(1000, 200) },
        {
          ...base,
          id: 'new',
          startedAt: 2,
          endedAt: NOW - 2 * 3_600_000,
          effort: 'high',
          detail: {
            models: { 'claude-sonnet-5-5': counts(100, 50), 'claude-opus-5-5': counts(900, 400, 0, 200000) },
            lastTs: NOW - 2 * 3_600_000,
            context: 200_000,
            messages: 30
          }
        }
      ],
      NOW
    )
    expect(result.sessions.map((s) => s.id)).toEqual(['new', 'old'])
    expect(result.sessions[0].models.map((m) => m.model)).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5'])
    expect(result.sessions[0]).toMatchObject({ effort: 'high', context: 200_000, messages: 30, tokens: 201_450 })
    expect(result.sessions[1].tokens).toBe(1200)
    expect(result.tokens).toBe(202_650)
    expect(result.advice).toEqual({ reason: 'large-after-break', sessionId: 'new' })
  })
  it('is empty and without advice when there are no sessions', () => {
    expect(buildTaskTokens([], NOW)).toEqual({ sessions: [], tokens: 0 })
  })
})

describe('linkSession by folder', () => {
  const tasks = [
    { key: 'A-1', projectId: 'p', projectPath: '/code/board', title: 'a', worktree: '/wt/board/pool-1' },
    { key: 'B-2', projectId: 'p', projectPath: '/code/board', title: 'b' }
  ]
  const session = { agent: 'claude' as const, id: 's', project: '/code/board', branch: '', title: 'nic' }
  it('links a session that ran inside the task worktree', () => {
    expect(linkSession({ ...session, cwd: '/wt/board/pool-1/src' }, tasks, [])?.key).toBe('A-1')
    expect(linkSession({ ...session, cwd: '/wt/board/pool-10' }, tasks, [])).toBeUndefined()
    expect(insideDir('/wt/board/pool-1/', '/wt/board/pool-1')).toBe(true)
  })
})
