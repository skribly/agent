/*
 * Plans and validates multi-agent pipeline execution DAGs, grouping independent
 * steps into parallel waves, detecting cycles or missing dependencies, and
 * enforcing per-wave concurrency caps.
 */

export interface PipelineDagStep {
  id: string
  agent: string
  prompt: string
  dependsOn?: readonly string[]
  continueOnError?: boolean
}

export interface PipelineWave {
  waveIndex: number
  stepIds: string[]
}

export type PipelinePlanResult =
  | { ok: true; waves: PipelineWave[]; totalSteps: number }
  | { ok: false; reason: 'duplicate_step' | 'missing_dependency' | 'cycle'; detail: string }

export function planPipelineDag(steps: readonly PipelineDagStep[], maxParallel = 4): PipelinePlanResult {
  const byId = new Map<string, PipelineDagStep>()
  for (const step of steps) {
    if (byId.has(step.id)) {
      return { ok: false, reason: 'duplicate_step', detail: step.id }
    }
    byId.set(step.id, step)
  }

  const inDegree = new Map<string, number>()
  const dependents = new Map<string, string[]>()

  for (const step of steps) {
    inDegree.set(step.id, 0)
    dependents.set(step.id, [])
  }

  for (const step of steps) {
    for (const dep of step.dependsOn ?? []) {
      if (!byId.has(dep)) {
        return { ok: false, reason: 'missing_dependency', detail: `${step.id} -> ${dep}` }
      }
      inDegree.set(step.id, (inDegree.get(step.id) ?? 0) + 1)
      dependents.get(dep)?.push(step.id)
    }
  }

  const cap = Math.max(1, maxParallel)
  const waves: PipelineWave[] = []
  let scheduled = 0
  let ready = [...inDegree.entries()]
    .filter(([, deg]) => deg === 0)
    .map(([id]) => id)
    .toSorted((a, b) => a.localeCompare(b))

  while (ready.length > 0) {
    const batch = ready.slice(0, cap)
    const deferred = ready.slice(cap)
    waves.push({ waveIndex: waves.length, stepIds: batch })
    scheduled += batch.length

    const newlyReady: string[] = [...deferred]
    for (const id of batch) {
      for (const child of dependents.get(id) ?? []) {
        const nextDeg = (inDegree.get(child) ?? 1) - 1
        inDegree.set(child, nextDeg)
        if (nextDeg === 0) newlyReady.push(child)
      }
    }
    ready = newlyReady.toSorted((a, b) => a.localeCompare(b))
  }

  if (scheduled !== steps.length) {
    const stuck = [...inDegree.entries()]
      .filter(([, deg]) => deg > 0)
      .map(([id]) => id)
      .toSorted((a, b) => a.localeCompare(b))
    return { ok: false, reason: 'cycle', detail: stuck.join(', ') }
  }

  return { ok: true, waves, totalSteps: steps.length }
}
