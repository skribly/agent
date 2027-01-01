/*
 * Tests of the estimate shown before a large message is sent and before a pipeline starts (src/shared/cost-estimate.ts):
 * the rough token count per alphabet, the limit under which nothing is said, the conversation priced from the cache and
 * at the long-context prices, the context window that is too small, and a pipeline estimated from its earlier runs,
 * from alike steps of other pipelines, or left unknown.
 */
import { describe, expect, it } from 'vitest'
import { addRows, pipelineEstimate, promptEstimate, rowTokens, textTokens } from '../src/shared/cost-estimate'
import { effectivePrices, findPrice, rowCost } from '../src/shared/cost'
import type { Pipeline, PipelineRun, PipelineStep, UsageRow } from '../src/shared/types'

const prices = effectivePrices()
const row = (over: Partial<UsageRow> = {}): UsageRow => ({
  agent: 'claude',
  model: 'claude-opus-5',
  input: 100,
  output: 1000,
  cacheWrite: 10_000,
  cacheRead: 100_000,
  ...over
})
const step = (id: string, over: Partial<PipelineStep> = {}): PipelineStep => ({
  id,
  agent: 'claude',
  role: id,
  prompt: 'Do it',
  stage: 1,
  allowEdits: false,
  ...over
})
const pipeline = (id: string, steps: PipelineStep[]): Pipeline => ({ id, name: id, description: '', steps })
const run = (p: Pipeline, startedAt: string, usage: Record<string, UsageRow[] | undefined>): PipelineRun => ({
  id: `${p.id}-${startedAt}`,
  pipelineId: p.id,
  projectId: 'x',
  goal: 'g',
  status: 'done',
  startedAt,
  handoffFile: '/x/handoff.md',
  pipeline: p,
  steps: p.steps.map((s) => ({ stepId: s.id, status: 'done', output: '', usage: usage[s.id] }))
})

describe('textTokens', () => {
  it('counts four Latin letters as one token and rounds up', () => {
    expect(textTokens('')).toBe(0)
    expect(textTokens('abcd')).toBe(1)
    expect(textTokens('a'.repeat(4001))).toBe(1001)
  })

  it('counts accented letters, Cyrillic and Chinese as more', () => {
    expect(textTokens('żółć')).toBe(3)
    expect(textTokens('привет')).toBe(4)
    expect(textTokens('中文字符')).toBe(4)
  })
})

describe('promptEstimate', () => {
  it('says nothing below the limit, and never when the limit is zero', () => {
    expect(promptEstimate({ prompt: 19_999, above: 20_000 })).toBeUndefined()
    expect(promptEstimate({ prompt: 900_000, above: 0 })).toBeUndefined()
  })

  it('does not take a long conversation for a large message', () => {
    expect(promptEstimate({ prompt: 50, context: 180_000, above: 20_000 })).toBeUndefined()
  })

  it('prices the message as input and the conversation as read from the cache', () => {
    const price = findPrice('claude-opus-5', prices)
    const estimate = promptEstimate({ prompt: 40_000, context: 100_000, above: 20_000, price })
    expect(estimate).toMatchObject({ prompt: 40_000, total: 140_000, overflow: false })
    const cost = rowCost(estimate?.counts ?? row(), 'claude', 'claude-opus-5', prices)
    expect(cost.total).toBeCloseTo((40_000 * (price?.input ?? 0) + 100_000 * (price?.cacheRead ?? 0)) / 1e6)
    expect(cost.unpriced).toBe(0)
  })

  it('prices the conversation as input when the model has no price for the cache', () => {
    expect(promptEstimate({ prompt: 30_000, context: 10_000, above: 1, price: {} })?.counts).toEqual({
      input: 40_000,
      output: 0,
      cacheWrite: 0,
      cacheRead: 0
    })
  })

  it('uses the long-context prices once the whole request is over the threshold of the model', () => {
    const price = { cacheRead: 0.5, long: { above: 200_000, input: 10, output: 40 } }
    expect(promptEstimate({ prompt: 60_000, context: 100_000, above: 1, price })?.counts.long).toBeUndefined()
    expect(promptEstimate({ prompt: 60_000, context: 150_000, above: 1, price })?.counts.long).toEqual({
      input: 60_000,
      output: 0,
      cacheWrite: 0,
      cacheRead: 150_000
    })
  })

  it('says when the message does not fit in the context window', () => {
    expect(promptEstimate({ prompt: 60_000, context: 150_000, window: 200_000, above: 1 })?.overflow).toBe(true)
    expect(promptEstimate({ prompt: 60_000, context: 150_000, above: 1 })?.overflow).toBe(false)
  })
})

describe('pipelineEstimate', () => {
  const plan = step('plan')
  const build = step('build', { agent: 'codex', allowEdits: true, stage: 2 })
  const own = pipeline('own', [plan, build])

  it('averages what the same steps used in earlier runs', () => {
    const runs = [
      run(own, '2026-12-01T10:00:00Z', { plan: [row({ output: 1000 })], build: [row({ agent: 'codex', model: '' })] }),
      run(own, '2026-12-02T10:00:00Z', { plan: [row({ output: 3000 })], build: [row({ agent: 'codex', model: '' })] })
    ]
    const estimate = pipelineEstimate(own, runs)
    expect(estimate.rows).toEqual([row({ output: 2000 }), row({ agent: 'codex', model: '' })])
    expect(estimate).toMatchObject({ unknown: [], borrowed: false })
    expect(estimate.tokens).toBe(rowTokens(row({ output: 2000 })) + rowTokens(row()))
  })

  it('looks only at the five newest runs', () => {
    const runs = Array.from({ length: 7 }, (_, i) =>
      run(pipeline('own', [plan]), `2026-12-0${i + 1}T10:00:00Z`, { plan: [row({ output: i < 2 ? 1_000_000 : 500 })] })
    )
    expect(pipelineEstimate(pipeline('own', [plan]), runs).rows[0].output).toBe(500)
  })

  it('borrows the use of alike steps for a step that never ran, and says so', () => {
    const other = pipeline('other', [step('read'), step('edit', { allowEdits: true })])
    const runs = [run(other, '2026-12-01T10:00:00Z', { read: [row({ output: 700 })], edit: [row({ output: 90_000 })] })]
    const estimate = pipelineEstimate(own, runs)
    expect(estimate.rows).toEqual([row({ output: 700 })])
    expect(estimate.borrowed).toBe(true)
    expect(estimate.unknown).toEqual([build])
  })

  it('knows nothing before the first run and never counts a question to the person', () => {
    const asks = pipeline('asks', [plan, step('ask', { question: { prompt: 'Go on?', choices: ['Yes', 'No'] } })])
    expect(pipelineEstimate(asks, [])).toEqual({ rows: [], tokens: 0, unknown: [plan], borrowed: false })
  })

  it('skips a step that failed and a run without a measurement', () => {
    const failed = run(own, '2026-12-02T10:00:00Z', { plan: [row()] })
    failed.steps[0].status = 'failed'
    expect(pipelineEstimate(own, [failed, run(own, '2026-12-01T10:00:00Z', {})]).unknown).toEqual([plan, build])
  })

  it('finds the steps of an old run saved without a copy of its pipeline', () => {
    const old = run(own, '2026-12-02T10:00:00Z', { plan: [row()] })
    delete old.pipeline
    expect(pipelineEstimate(own, [old]).rows).toEqual([])
    expect(pipelineEstimate(own, [old], [own]).rows).toEqual([row()])
  })
})

describe('addRows', () => {
  it('joins rows of one agent and model and leaves its input alone', () => {
    const first = [row()]
    expect(addRows(first, [row(), row({ model: 'claude-haiku-5-5' })])).toEqual([
      row({ input: 200, output: 2000, cacheWrite: 20_000, cacheRead: 200_000 }),
      row({ model: 'claude-haiku-5-5' })
    ])
    expect(first).toEqual([row()])
  })
})
