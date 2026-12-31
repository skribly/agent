/*
 * Steps of a pipeline that work at the same time and may change files in the same project folder.
 *
 * parallelWriters names the stages in which two or more steps may change files; a question to the person runs no agent
 * and does not count. oneAfterAnother moves the steps so that no stage has two of them: the first one stays with the
 * steps that only read, each next one gets a stage of its own right after it, and the later stages move by as many.
 * pipelineWorkId is the name under which the watch over sessions knows a step of a run, and pipelineWorkOf reads it back.
 */
import type { PipelineStep } from './types'

export interface ParallelWriters {
  stage: number
  steps: PipelineStep[]
}

const PREFIX = 'pipeline:'

export const pipelineWorkId = (runId: string, stepId: string): string => `${PREFIX}${runId}:${stepId}`

export function pipelineWorkOf(id: string): { runId: string; stepId: string } | undefined {
  if (!id.startsWith(PREFIX)) return undefined
  const [runId, ...rest] = id.slice(PREFIX.length).split(':')
  return { runId, stepId: rest.join(':') }
}

const writes = (step: PipelineStep): boolean => step.allowEdits && !step.question

const stagesOf = (steps: readonly PipelineStep[]): number[] =>
  [...new Set(steps.map((step) => step.stage))].toSorted((a, b) => a - b)

export const parallelWriters = (steps: readonly PipelineStep[]): ParallelWriters[] =>
  stagesOf(steps)
    .map((stage) => ({ stage, steps: steps.filter((step) => step.stage === stage && writes(step)) }))
    .filter((found) => found.steps.length > 1)

export function oneAfterAnother(steps: readonly PipelineStep[]): PipelineStep[] {
  const placed = new Map<string, number>()
  let moved = 0
  for (const stage of stagesOf(steps)) {
    let writers = 0
    for (const step of steps.filter((one) => one.stage === stage)) {
      if (writes(step)) writers += 1
      placed.set(step.id, stage + moved + (writes(step) ? writers - 1 : 0))
    }
    moved += Math.max(0, writers - 1)
  }
  return steps.map((step) => ({ ...step, stage: placed.get(step.id) ?? step.stage }))
}
