/*
 * Tests the cost tools of `skribly mcp`: a task is priced session by session with the price table in force, an agent
 * without a usage reader keeps its tokens and gets no price, an unknown or empty key is refused, and the summary of
 * today and this month says its currency.
 */
import { describe, expect, it, vi } from 'vitest'
import type { Project, TaskTokens } from '@shared/types'

vi.mock('electron', () => import('./helpers/electron'))
const tokens: TaskTokens = {
  tokens: 3_000_500,
  sessions: [
    {
      agent: 'claude',
      id: 's1',
      title: 'Fix login',
      startedAt: Date.UTC(2026, 11, 10, 9),
      endedAt: Date.UTC(2026, 11, 10, 10),
      tokens: 3_000_000,
      models: [
        {
          model: 'claude-sonnet-4-5',
          counts: { input: 1_000_000, output: 1_000_000, cacheWrite: 0, cacheRead: 1_000_000 }
        }
      ]
    },
    {
      agent: 'gemini',
      id: 's2',
      title: 'Review',
      startedAt: Date.UTC(2026, 11, 10, 11),
      endedAt: Date.UTC(2026, 11, 10, 12),
      tokens: 500,
      models: []
    }
  ]
}
vi.mock('../src/main/services/task-tokens', () => ({
  taskTokens: vi.fn<() => Promise<TaskTokens>>(async () => tokens)
}))
vi.mock('../src/main/services/tasks', () => ({
  localTasks: () => [{ key: 'APP-1', projectId: 'p1' }]
}))
vi.mock('../src/main/services/cost', async () => {
  const shared = await import('../src/shared/cost')
  return {
    currentPrices: () => shared.effectivePrices([]),
    costSummary: async () => ({ day: '2026-12-11', month: '2026-12', total: {}, agents: {} })
  }
})
vi.mock('../src/main/services/settings', async () => {
  const { normalizeCost } = await import('../src/shared/cost')
  return { getSettings: () => ({ cost: normalizeCost({}) }) }
})

const { taskCostView, costSummaryView } = await import('../src/main/services/mcp-cost')
const project = { id: 'p1', name: 'app', path: '/tmp/app' } as Project

describe('taskCostView', () => {
  it('prices the priced agents session by session and keeps tokens for the others', async () => {
    const view = await taskCostView(project, ' APP-1 ')
    const [claude, gemini] = view.sessions
    expect({ key: view.key, currency: view.currency, count: view.sessions.length }).toEqual({
      key: 'APP-1',
      currency: 'USD',
      count: 2
    })
    expect(claude?.usd).toBeGreaterThan(0)
    expect(view.usd).toBe(claude?.usd)
    expect({ usd: gemini?.usd, tokens: gemini?.tokens, cost: gemini?.cost }).toEqual({
      usd: undefined,
      tokens: 500,
      cost: undefined
    })
    expect(claude?.startedAt).toBe('2026-12-10T09:00:00.000Z')
  })

  it('refuses an empty or unknown key', async () => {
    await expect(taskCostView(project, '')).rejects.toThrow('Give the task key.')
    await expect(taskCostView(project, 'APP-9')).rejects.toThrow('There is no task "APP-9" in project app.')
  })
})

describe('costSummaryView', () => {
  it('names the currency', async () => {
    expect(await costSummaryView()).toMatchObject({ currency: 'USD', month: '2026-12' })
  })
})
