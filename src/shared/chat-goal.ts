/*
 * Pure helpers for a goal that stays on a chat until it is met, paused or
 * cleared, so each turn can keep the same target without repeating it.
 */
export type ChatGoalStatus = 'active' | 'paused' | 'met'

export interface ChatGoal {
  text: string
  status: ChatGoalStatus
}

export function parseChatGoal(raw: unknown): ChatGoal | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const rec = raw as Record<string, unknown>
  const text = typeof rec.text === 'string' ? rec.text.trim() : ''
  if (!text) return undefined
  const status = rec.status === 'paused' || rec.status === 'met' ? rec.status : 'active'
  return { text, status }
}

const GOAL_HEAD = 'Current goal (keep working toward this until it is met, paused or cleared):\n'

export const hasGoalHead = (prompt: string): boolean => prompt.startsWith(GOAL_HEAD)

export function withGoal(prompt: string, goal?: ChatGoal): string {
  const parsed = parseChatGoal(goal)
  if (!parsed || parsed.status !== 'active') return prompt
  return `${GOAL_HEAD}${parsed.text}\n\n${prompt}`
}
