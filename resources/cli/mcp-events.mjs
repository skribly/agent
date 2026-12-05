/*
 * Pure helpers for the milestone notifications of `skribly mcp`: a turn ended, an agent waits for the person, or a
 * pull request changed. The MCP process diffs snapshots from the app and writes JSON-RPC notifications on stdout.
 * No DOM and no app here, so the tests share the same comparison.
 */

export const DEFAULT_INTERVAL_MS = 2000

export function intervalFromEnv(env = process.env) {
  const n = Number(env.SKRIBLY_MCP_EVENTS_MS)
  return Number.isFinite(n) && n >= 50 && n <= 60_000 ? Math.floor(n) : DEFAULT_INTERVAL_MS
}

export function agentEvents(prev = [], next = []) {
  const before = new Map(prev.map((a) => [a.id, a]))
  const events = []
  for (const agent of next) {
    if (!agent?.id) continue
    const last = before.get(agent.id)
    if (!last) continue
    if (last.status === 'working' && (agent.status === 'done' || agent.status === 'idle' || agent.status === 'exited'))
      events.push({ type: 'turn-ended', agent })
    if (last.status !== 'blocked' && agent.status === 'blocked') events.push({ type: 'waiting', agent })
  }
  return events
}

const prKey = (pr) =>
  pr?.url || (pr?.project && pr?.number !== undefined && pr?.number !== null ? `${pr.project}#${pr.number}` : undefined)

export function prEvents(prev = [], next = []) {
  const before = new Map(prev.map((pr) => [prKey(pr), pr]).filter(([k]) => k))
  const events = []
  for (const pullRequest of next) {
    const key = prKey(pullRequest)
    if (!key) continue
    const last = before.get(key)
    if (
      !last ||
      last.state !== pullRequest.state ||
      last.title !== pullRequest.title ||
      last.updatedAt !== pullRequest.updatedAt ||
      last.url !== pullRequest.url
    )
      events.push({ type: 'pr-changed', pullRequest })
  }
  for (const [key, last] of before) {
    if (![...next].some((pr) => prKey(pr) === key))
      events.push({ type: 'pr-changed', pullRequest: { ...last, state: 'CLOSED' } })
  }
  return events
}

export function diffEvents(prev = {}, next = {}) {
  return [...agentEvents(prev.agents, next.agents), ...prEvents(prev.pullRequests, next.pullRequests)]
}
