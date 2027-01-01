/*
 * Renders the notices shown before a large message is sent and before a pipeline starts (components/CostNotice.tsx) to
 * static markup: nothing for a short message, tokens and the least cost for a large one, tokens alone when cost is off
 * or the model has no price, the warning when it does not fit, and the three states of a pipeline.
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeCost } from '@shared/cost'
import type { Pipeline, PipelineRun, Settings } from '@shared/types'
import { PipelineCostNotice, PromptCostNotice, RunUsage } from '../../src/renderer/src/components/CostNotice'
import type { Chat, ChatStats } from '../../src/renderer/src/store/chats'

const store = vi.hoisted(() => ({ state: { agents: [] } as Record<string, unknown> }))
vi.mock('../../src/renderer/src/lib/api', () => ({ api: {}, on: () => () => undefined, isMac: false }))
vi.mock('../../src/renderer/src/store/app', () => ({
  useApp: (select?: (s: Record<string, unknown>) => unknown) => (select ? select(store.state) : store.state),
  attempt: async (run: () => unknown) => run()
}))

const withCost = (cost: unknown): void => {
  store.state.settings = { cost: normalizeCost(cost) } as Settings
}
const plain = (html: string): string =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const LARGE = 'a'.repeat(160_000)
const notice = (text: string, chat: Partial<Chat> = {}, stats?: Partial<ChatStats>): string =>
  plain(
    renderToStaticMarkup(
      createElement(PromptCostNotice, {
        chat: { agent: 'claude', stats: { subagents: 0, model: 'claude-opus-5', ...stats }, ...chat },
        text,
        files: []
      })
    )
  )

const pipeline: Pipeline = {
  id: 'p',
  name: 'p',
  description: '',
  steps: [{ id: 'a', agent: 'claude', role: 'Planista', prompt: 'x', stage: 1, allowEdits: false }]
}
const run: PipelineRun = {
  id: 'r',
  pipelineId: 'p',
  projectId: 'x',
  goal: 'g',
  status: 'done',
  startedAt: '2026-12-01T10:00:00Z',
  handoffFile: '',
  pipeline,
  steps: [
    {
      stepId: 'a',
      status: 'done',
      output: '',
      usage: [
        { agent: 'claude', model: 'claude-opus-5', input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 200_000 }
      ]
    }
  ]
}
const before = (p: Pipeline, runs: PipelineRun[], pipelines = [p]): string =>
  plain(renderToStaticMarkup(createElement(PipelineCostNotice, { pipeline: p, pipelines, runs })))

beforeEach(() => withCost({}))

describe('PromptCostNotice', () => {
  it('says nothing about a short message, nor when the limit is switched off', () => {
    expect(notice('Popraw test', {}, { tokens: 190_000 })).toBe('')
    withCost({ largePrompt: 0 })
    expect(notice(LARGE)).toBe('')
  })

  it('says how many tokens a large message has and the least it costs', () => {
    const text = notice(LARGE)
    expect(text).toContain('Duży prompt: około 40 tys. tokenów')
    expect(text).toContain('co najmniej 0,20 USD')
    expect(notice(LARGE, {}, { tokens: 100_000 })).toContain('razem z rozmową: 140 tys.')
  })

  it('gives tokens alone when cost is off, the model has no price or the agent is not priced by tokens', () => {
    expect(notice(LARGE, { stats: undefined, model: 'opus' })).not.toContain('co najmniej')
    expect(notice(LARGE, { agent: 'copilot' })).not.toContain('co najmniej')
    withCost({ show: false })
    const text = notice(LARGE)
    expect(text).toContain('40 tys.')
    expect(text).not.toContain('USD')
  })

  it('warns when the message does not fit in the context window', () => {
    expect(notice(LARGE, {}, { tokens: 170_000, contextWindow: 200_000 })).toContain(
      'Nie zmieści się w oknie kontekstu tego modelu (200 tys.).'
    )
  })
})

describe('PipelineCostNotice', () => {
  it('waits for the first run', () => {
    expect(before(pipeline, [])).toContain('po pierwszym uruchomieniu')
  })

  it('shows the average of the earlier runs with its cost', () => {
    const text = before(pipeline, [run])
    expect(text).toContain('Jedno uruchomienie zużywa około 1,2 mln tokenów · 5,10 USD')
    expect(text).toContain('średnia z ostatnich uruchomień')
  })

  it('says that the number comes from alike steps and names the steps without a measurement', () => {
    const other: Pipeline = {
      ...pipeline,
      id: 'q',
      steps: [pipeline.steps[0], { ...pipeline.steps[0], id: 'b', agent: 'gemini', role: 'Dokumentacja' }]
    }
    const text = before(other, [run], [other, pipeline])
    expect(text).toContain('szacunek z podobnych kroków innych potoków')
    expect(text).toContain('bez pomiaru: Dokumentacja')
  })
})

describe('RunUsage', () => {
  it('shows what a finished run used, and nothing for a run without a measurement', () => {
    expect(plain(renderToStaticMarkup(createElement(RunUsage, { run })))).toContain(
      'Zużycie: 1,2 mln tokenów · 5,10 USD'
    )
    const old = { ...run, steps: [{ stepId: 'a', status: 'done' as const, output: '' }] }
    expect(renderToStaticMarkup(createElement(RunUsage, { run: old }))).toBe('')
  })
})
