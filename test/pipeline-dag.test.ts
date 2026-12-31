/*
 * Verifies multi-agent pipeline DAG wave planning, concurrency caps, missing
 * dependency detection, and cycle rejection.
 */

import { describe, expect, it } from 'vitest'
import { planPipelineDag } from '../src/shared/pipeline-dag'

describe('pipeline-dag', () => {
  it('groups independent steps into parallel waves respecting maxParallel', () => {
    const plan = planPipelineDag(
      [
        { id: 'research', agent: 'gemini', prompt: 'Inspect repo' },
        { id: 'backend', agent: 'claude', prompt: 'Build API', dependsOn: ['research'] },
        { id: 'frontend', agent: 'claude', prompt: 'Build UI', dependsOn: ['research'] },
        { id: 'tests', agent: 'codex', prompt: 'Run tests', dependsOn: ['backend', 'frontend'] }
      ],
      2
    )

    if (!plan.ok) throw new Error('expected valid DAG plan')
    expect(plan.waves).toEqual([
      { waveIndex: 0, stepIds: ['research'] },
      { waveIndex: 1, stepIds: ['backend', 'frontend'] },
      { waveIndex: 2, stepIds: ['tests'] }
    ])
  })

  it('rejects missing dependencies and cycles', () => {
    expect(planPipelineDag([{ id: 'a', agent: 'claude', prompt: 'x', dependsOn: ['nope'] }])).toEqual({
      ok: false,
      reason: 'missing_dependency',
      detail: 'a -> nope'
    })

    expect(
      planPipelineDag([
        { id: 'a', agent: 'claude', prompt: 'x', dependsOn: ['b'] },
        { id: 'b', agent: 'claude', prompt: 'y', dependsOn: ['a'] }
      ])
    ).toEqual({
      ok: false,
      reason: 'cycle',
      detail: 'a, b'
    })
  })
})
