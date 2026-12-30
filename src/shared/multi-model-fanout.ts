/*
 * Plans multi-model fan-out runs where one prompt spawns a dedicated thread
 * and isolated git worktree branch for each selected model target.
 */

export interface FanoutModelTarget {
  provider: string
  model: string
  effort?: 'low' | 'medium' | 'high'
  label?: string
}

export interface MultiModelFanoutInput {
  prompt: string
  baseBranch: string
  baseTitle?: string
  runId: string
  targets: readonly FanoutModelTarget[]
  maxTargets?: number
}

export interface FanoutBranchPlan {
  index: number
  key: string
  provider: string
  model: string
  effort?: 'low' | 'medium' | 'high'
  title: string
  branchName: string
  worktreeSlug: string
  prompt: string
}

export interface MultiModelFanoutPlan {
  runId: string
  baseBranch: string
  prompt: string
  branches: FanoutBranchPlan[]
  truncatedCount: number
}

const DEFAULT_MAX_TARGETS = 6

function slugify(value: string, maxLen = 36): string {
  const clean = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return (clean || 'model').slice(0, maxLen).replace(/-+$/g, '') || 'model'
}

function buildTargetKey(target: FanoutModelTarget): string {
  return `${target.provider.trim().toLowerCase()}:${target.model.trim().toLowerCase()}:${target.effort ?? ''}`
}

export function planMultiModelFanout(input: MultiModelFanoutInput): MultiModelFanoutPlan {
  const prompt = input.prompt.trim()
  const baseBranch = input.baseBranch.trim() || 'develop'
  const runSlug = slugify(input.runId, 16)
  const titlePrefix = (input.baseTitle?.trim() || prompt.replace(/\s+/g, ' ').slice(0, 48)).trim()
  const maxTargets = Math.max(1, input.maxTargets ?? DEFAULT_MAX_TARGETS)

  const seen = new Set<string>()
  const uniqueTargets: FanoutModelTarget[] = []
  for (const target of input.targets) {
    if (!target.provider.trim() || !target.model.trim()) continue
    const key = buildTargetKey(target)
    if (seen.has(key)) continue
    seen.add(key)
    uniqueTargets.push(target)
  }

  const chosen = uniqueTargets.slice(0, maxTargets)
  const truncatedCount = Math.max(0, uniqueTargets.length - chosen.length)

  const branches: FanoutBranchPlan[] = []
  for (let i = 0; i < chosen.length; i += 1) {
    const target = chosen[i]
    const label = target.label?.trim() || target.model.trim()
    const modelSlug = slugify(`${target.provider}-${target.model}${target.effort ? `-${target.effort}` : ''}`, 32)
    const worktreeSlug = `fanout-${runSlug}-${i + 1}-${modelSlug}`
    branches.push({
      index: i,
      key: buildTargetKey(target),
      provider: target.provider.trim(),
      model: target.model.trim(),
      effort: target.effort,
      title: `${titlePrefix} [${label}]`,
      branchName: `fanout/${runSlug}/${i + 1}-${modelSlug}`,
      worktreeSlug,
      prompt
    })
  }

  return {
    runId: input.runId,
    baseBranch,
    prompt,
    branches,
    truncatedCount
  }
}
