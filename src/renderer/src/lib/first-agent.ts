/*
 * Decides which agents the First steps card offers to install or to sign in to. With no agent found it offers the
 * ones whose sign-in the app can open; with one found and none started yet it offers the sign-in of those that are
 * installed; after the first start it offers nothing. The app cannot tell whether an agent is signed in.
 */
export const LOGIN_AGENTS: readonly string[] = ['claude', 'codex', 'cursor', 'gemini', 'grok', 'antigravity']

export interface AgentOffer {
  id: string
  name: string
  tool: string
  login: boolean
}

export function agentOffers(
  agents: readonly { id: string; name: string; installed: boolean }[],
  started: boolean
): AgentOffer[] {
  const login = agents.some((a) => a.installed)
  if (login && started) return []
  return agents
    .filter((a) => LOGIN_AGENTS.includes(a.id) && a.installed === login)
    .map((a) => ({ id: a.id, name: a.name, tool: login ? `login:${a.id}` : a.id, login }))
}
