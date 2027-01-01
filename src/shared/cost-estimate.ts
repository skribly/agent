/*
 * Says before the work starts how much a message or a pipeline will use. Pure functions; the prices come from the
 * price table of cost.ts, so an estimate and the cost shown afterwards never disagree about a price.
 *
 * - textTokens counts the tokens of a text roughly: four Latin letters a token, other alphabets and accented letters
 *   more. It is shown as "about", never as a count.
 * - promptEstimate describes the first request of a message: its new part (the text and the attached files) and the
 *   conversation sent with it. The conversation is priced as read from the cache, because the agents keep it there;
 *   when the cache has expired it costs more, and the agent asks the model again after every tool, so the amount is
 *   the least the message will cost. There is no estimate below the limit the person chose. "overflow" says that the
 *   whole does not fit in the context window of the model.
 * - pipelineEstimate adds up what the same steps used in earlier runs. The words of a step say nothing about the cost
 *   of its work, so a step that never ran borrows the average of the steps the same agent ran with the same right to
 *   change files, in any pipeline; with no such step it stays unknown and is counted in `unknown`, not guessed.
 * - addRows joins the use of two runs per agent and model.
 */
import type { TierPrice } from './prices'
import type { Pipeline, PipelineRun, PipelineStep, UsageCounts, UsageRow } from './types'

export const LARGE_PROMPT_TOKENS = 20_000
export const IMAGE_TOKENS = 1600
const SAMPLES = 5
const KINDS = ['input', 'output', 'cacheWrite', 'cacheRead'] as const

export function textTokens(text: string): number {
  let tokens = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    tokens += code < 0x80 ? 0.25 : code < 0x2e80 ? 0.6 : 1
  }
  return Math.ceil(tokens)
}

export const rowTokens = (row: UsageCounts): number => KINDS.reduce((sum, kind) => sum + row[kind], 0)

export interface PromptEstimate {
  prompt: number
  total: number
  counts: UsageCounts & { long?: UsageCounts }
  overflow: boolean
}

export function promptEstimate(o: {
  prompt: number
  context?: number
  window?: number
  above: number
  price?: { cacheRead?: number; long?: TierPrice & { above: number } }
}): PromptEstimate | undefined {
  if (!(o.above > 0) || o.prompt < o.above) return undefined
  const context = Math.max(0, o.context ?? 0)
  const total = o.prompt + context
  const cached = o.price?.cacheRead === undefined ? 0 : context
  const counts: UsageCounts = { input: total - cached, output: 0, cacheWrite: 0, cacheRead: cached }
  const long = o.price?.long && total > o.price.long.above
  return {
    prompt: o.prompt,
    total,
    counts: long ? { ...counts, long: { ...counts } } : counts,
    overflow: Boolean(o.window && total > o.window)
  }
}

export function addRows(into: readonly UsageRow[], more: readonly UsageRow[]): UsageRow[] {
  const rows = new Map<string, UsageRow>()
  for (const row of [...into, ...more]) {
    const key = `${row.agent} ${row.model}`
    const seen = rows.get(key)
    if (!seen) rows.set(key, { ...row })
    else for (const kind of KINDS) seen[kind] += row[kind]
  }
  return [...rows.values()]
}

const share = (row: UsageRow, parts: number): UsageRow => ({
  agent: row.agent,
  model: row.model,
  input: Math.round(row.input / parts),
  output: Math.round(row.output / parts),
  cacheWrite: Math.round(row.cacheWrite / parts),
  cacheRead: Math.round(row.cacheRead / parts)
})

export interface PipelineEstimate {
  rows: UsageRow[]
  tokens: number
  unknown: PipelineStep[]
  borrowed: boolean
}

export function pipelineEstimate(
  pipeline: Pipeline,
  runs: readonly PipelineRun[],
  pipelines: readonly Pipeline[] = []
): PipelineEstimate {
  const measured = runs.flatMap((run) => {
    const steps = (run.pipeline ?? pipelines.find((p) => p.id === run.pipelineId))?.steps ?? []
    return run.steps.flatMap((state) => {
      const step = steps.find((s) => s.id === state.stepId)
      return step && state.status === 'done' && state.usage?.length
        ? [{ at: run.startedAt, pipelineId: run.pipelineId, step, rows: state.usage }]
        : []
    })
  })
  measured.sort((a, b) => b.at.localeCompare(a.at))
  let rows: UsageRow[] = []
  let borrowed = false
  const unknown: PipelineStep[] = []
  for (const step of pipeline.steps) {
    if (step.question) continue
    const alike = measured.filter((m) => m.step.agent === step.agent && m.step.allowEdits === step.allowEdits)
    const own = alike.filter((m) => m.pipelineId === pipeline.id && m.step.id === step.id)
    const used = (own.length ? own : alike).slice(0, SAMPLES)
    if (!used.length) {
      unknown.push(step)
      continue
    }
    if (!own.length) borrowed = true
    rows = addRows(
      rows,
      addRows(
        [],
        used.flatMap((m) => m.rows)
      ).map((row) => share(row, used.length))
    )
  }
  return { rows, tokens: rows.reduce((sum, row) => sum + rowTokens(row), 0), unknown, borrowed }
}
