/*
 * Estimates token counts and USD cost before sending a large prompt or starting a multi-step
 * pipeline, so users see an upfront warning when an action exceeds their configured threshold.
 */

export interface ModelRatePerMillion {
  inputUsd: number
  outputUsd: number
}

export interface PromptCostEstimate {
  estimatedInputTokens: number
  estimatedOutputTokens: number
  estimatedUsd: number
  aboveWarningThreshold: boolean
}

export interface PipelineStepEstimateInput {
  name: string
  promptText: string
  attachmentBytes?: number
  expectedOutputTokens?: number
  rate: ModelRatePerMillion
}

export interface PipelineCostEstimate {
  steps: Array<{ name: string; estimate: PromptCostEstimate }>
  totalInputTokens: number
  totalOutputTokens: number
  totalUsd: number
  aboveWarningThreshold: boolean
}

export function estimateTokensFromText(text: string): number {
  const trimmed = text.trim()
  if (trimmed.length === 0) return 0
  return Math.max(1, Math.ceil(trimmed.length / 4))
}

export function estimatePromptCost(input: {
  promptText: string
  attachmentBytes?: number
  contextTokens?: number
  expectedOutputTokens?: number
  rate: ModelRatePerMillion
  warningThresholdUsd?: number
}): PromptCostEstimate {
  const textTokens = estimateTokensFromText(input.promptText)
  const attachmentTokens = Math.ceil(Math.max(0, input.attachmentBytes ?? 0) / 4)
  const estimatedInputTokens = textTokens + attachmentTokens + Math.max(0, input.contextTokens ?? 0)
  const estimatedOutputTokens = Math.max(0, input.expectedOutputTokens ?? 1000)
  const rawUsd =
    (estimatedInputTokens / 1_000_000) * input.rate.inputUsd +
    (estimatedOutputTokens / 1_000_000) * input.rate.outputUsd
  const estimatedUsd = Number(rawUsd.toFixed(6))
  const threshold = input.warningThresholdUsd ?? 0.5
  return {
    estimatedInputTokens,
    estimatedOutputTokens,
    estimatedUsd,
    aboveWarningThreshold: estimatedUsd >= threshold
  }
}

export function estimatePipelineCost(
  steps: readonly PipelineStepEstimateInput[],
  warningThresholdUsd = 1.0
): PipelineCostEstimate {
  const outSteps: Array<{ name: string; estimate: PromptCostEstimate }> = []
  let totalInputTokens = 0
  let totalOutputTokens = 0
  let totalUsd = 0

  for (const step of steps) {
    const est = estimatePromptCost({
      promptText: step.promptText,
      ...(step.attachmentBytes === undefined ? {} : { attachmentBytes: step.attachmentBytes }),
      ...(step.expectedOutputTokens === undefined ? {} : { expectedOutputTokens: step.expectedOutputTokens }),
      rate: step.rate,
      warningThresholdUsd
    })
    outSteps.push({ name: step.name, estimate: est })
    totalInputTokens += est.estimatedInputTokens
    totalOutputTokens += est.estimatedOutputTokens
    totalUsd += est.estimatedUsd
  }

  const rounded = Number(totalUsd.toFixed(6))
  return {
    steps: outSteps,
    totalInputTokens,
    totalOutputTokens,
    totalUsd: rounded,
    aboveWarningThreshold: rounded >= warningThresholdUsd
  }
}
