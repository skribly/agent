/*
 * Verifies pre-flight prompt and multi-step pipeline token/cost estimation and threshold warnings.
 */
import { describe, expect, it } from 'vitest'
import { estimatePipelineCost, estimatePromptCost } from '../src/shared/cost-estimate'

describe('cost-estimate', () => {
  it('estimates prompt and pipeline cost upfront and flags threshold breaches', () => {
    const prompt = estimatePromptCost({
      promptText: 'a'.repeat(400_000),
      expectedOutputTokens: 4_000,
      rate: { inputUsd: 3, outputUsd: 15 },
      warningThresholdUsd: 0.25
    })
    expect(prompt.estimatedInputTokens).toBe(100_000)
    expect(prompt.estimatedUsd).toBeCloseTo(0.36, 4)
    expect(prompt.aboveWarningThreshold).toBe(true)

    const pipeline = estimatePipelineCost(
      [
        { name: 'plan', promptText: 'Plan changes', expectedOutputTokens: 1_000, rate: { inputUsd: 3, outputUsd: 15 } },
        { name: 'code', promptText: 'Implement', expectedOutputTokens: 2_000, rate: { inputUsd: 3, outputUsd: 15 } }
      ],
      0.04
    )
    expect(pipeline.steps).toHaveLength(2)
    expect(pipeline.totalOutputTokens).toBe(3_000)
    expect(pipeline.aboveWarningThreshold).toBe(true)
  })
})
