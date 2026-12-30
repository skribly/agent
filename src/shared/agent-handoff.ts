/*
 * Builds structured multi-agent handoff packets and completion reports so a
 * coordinator can delegate bounded file scopes, done criteria, and budgets
 * to worker agents without losing context.
 */

export interface AgentHandoffPacket {
  handoffId: string
  fromAgent: string
  toAgent: string
  taskKey?: string
  goal: string
  ownedPaths: string[]
  readOnlyPaths: string[]
  doneCriteria: string[]
  maxCostUsd?: number
  createdAt: number
}

export interface AgentHandoffReport {
  handoffId: string
  agent: string
  status: 'completed' | 'blocked' | 'failed'
  summary: string
  modifiedPaths: string[]
  verificationPassed: boolean
  blocker?: string
}

function cleanPaths(paths: readonly string[] | undefined): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of paths ?? []) {
    const clean = raw.trim().replace(/\\/g, '/')
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
  }
  return out.toSorted((a, b) => a.localeCompare(b))
}

export function createAgentHandoff(input: {
  handoffId: string
  fromAgent: string
  toAgent: string
  taskKey?: string
  goal: string
  ownedPaths?: readonly string[]
  readOnlyPaths?: readonly string[]
  doneCriteria: readonly string[]
  maxCostUsd?: number
  now?: number
}): AgentHandoffPacket {
  return {
    handoffId: input.handoffId.trim(),
    fromAgent: input.fromAgent.trim(),
    toAgent: input.toAgent.trim(),
    ...(input.taskKey?.trim() ? { taskKey: input.taskKey.trim() } : {}),
    goal: input.goal.trim(),
    ownedPaths: cleanPaths(input.ownedPaths),
    readOnlyPaths: cleanPaths(input.readOnlyPaths),
    doneCriteria: input.doneCriteria.map((c) => c.trim()).filter(Boolean),
    ...(input.maxCostUsd !== undefined ? { maxCostUsd: Math.max(0, input.maxCostUsd) } : {}),
    createdAt: input.now ?? Date.now()
  }
}

export function checkHandoffScopeViolations(packet: AgentHandoffPacket, report: AgentHandoffReport): string[] {
  if (packet.ownedPaths.length === 0) return []
  const violations: string[] = []
  for (const file of cleanPaths(report.modifiedPaths)) {
    const allowed = packet.ownedPaths.some(
      (prefix) => file === prefix || file.startsWith(`${prefix.replace(/\/$/, '')}/`)
    )
    if (!allowed) violations.push(file)
  }
  return violations
}

export function formatHandoffBriefMarkdown(packet: AgentHandoffPacket): string {
  const lines = [
    `## Handoff ${packet.handoffId} (${packet.fromAgent} -> ${packet.toAgent})`,
    '',
    `Goal: ${packet.goal}`
  ]
  if (packet.taskKey) lines.push(`Task: ${packet.taskKey}`)
  if (packet.ownedPaths.length > 0) lines.push(`Owned paths: ${packet.ownedPaths.join(', ')}`)
  if (packet.readOnlyPaths.length > 0) {
    lines.push(`Read-only context: ${packet.readOnlyPaths.join(', ')}`)
  }
  if (packet.doneCriteria.length > 0) {
    lines.push('', 'Done criteria:')
    for (const criterion of packet.doneCriteria) {
      lines.push(`- ${criterion}`)
    }
  }
  return lines.join('\n')
}
