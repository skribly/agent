/*
 * Steps of a pipeline that would change files at the same time: which stages are named, and how the steps are put one
 * after another without losing what runs beside them or the order of the stages.
 */
import { describe, expect, it } from 'vitest'
import { oneAfterAnother, parallelWriters, pipelineWorkId, pipelineWorkOf } from '../src/shared/pipeline-writers'
import type { PipelineStep } from '../src/shared/types'

const step = (id: string, stage: number, allowEdits = false, extra: Partial<PipelineStep> = {}): PipelineStep => ({
  id,
  agent: 'claude',
  role: id,
  prompt: '',
  stage,
  allowEdits,
  ...extra
})
const found = (steps: PipelineStep[]): string[] =>
  parallelWriters(steps).map(({ stage, steps: writers }) => `${stage}: ${writers.map((s) => s.id).join(' ')}`)
const stages = (steps: PipelineStep[]): string => steps.map((s) => `${s.id}${s.stage}`).join(' ')

const MIXED = [
  step('review', 5),
  step('api', 2, true),
  step('audit', 2),
  step('web', 2, true),
  step('docs', 2, true),
  step('plan', 1),
  step('fix', 3, true),
  step('tests', 3, true)
]

describe('steps that change files at the same time', () => {
  it('names the stages with two or more of them', () => {
    expect(found(MIXED)).toEqual(['2: api web docs', '3: fix tests'])
  })

  it('has nothing to say about readers, separate stages or a question to the person', () => {
    expect(found([step('a', 1), step('b', 1), step('c', 1, true), step('d', 2, true)])).toEqual([])
    expect(found([step('a', 1, true), step('ask', 1, true, { question: { prompt: '?', choices: ['Tak'] } })])).toEqual(
      []
    )
  })

  it('puts them one after another and keeps the order of everything else', () => {
    const ordered = oneAfterAnother(MIXED)
    expect(stages(ordered)).toBe('review8 api2 audit2 web3 docs4 plan1 fix5 tests6')
    expect(found(ordered)).toEqual([])
    expect(MIXED[3].stage).toBe(2)
  })

  it('leaves a pipeline that is in order as it is', () => {
    const steps = [step('plan', 1), step('build', 3, true), step('look', 3)]
    expect(oneAfterAnother(steps)).toEqual(steps)
  })
})

it('reads a step back from the name the watch knows it by, and no other session', () => {
  expect(pipelineWorkOf(pipelineWorkId('r1', 'build:2'))).toEqual({ runId: 'r1', stepId: 'build:2' })
  expect(pipelineWorkOf('chat-1')).toBeUndefined()
})
