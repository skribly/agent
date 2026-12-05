/*
 * Automation levels of a project: for each of commit, push and merge the person picks "ask first" (the default), "do it
 * without asking" or "never". The levels are stored in the project's config. Every agent session of the project gets
 * them in the variable SKRIBLY_AUTOMATION and, when it starts with a plain instruction, as one sentence at its end; the
 * pre-tool hook of the agent guard (Claude Code) enforces them on Bash commands. The module is pure.
 */

export const AUTOMATION_ACTIONS = ['commit', 'push', 'merge'] as const
export type AutomationAction = (typeof AUTOMATION_ACTIONS)[number]
export type AutomationLevel = 'ask' | 'auto' | 'never'
export type ProjectAutomation = Record<AutomationAction, AutomationLevel>

export const DEFAULT_AUTOMATION: ProjectAutomation = { commit: 'ask', push: 'ask', merge: 'ask' }

const isLevel = (v: unknown): v is AutomationLevel => v === 'ask' || v === 'auto' || v === 'never'

export function normalizeAutomation(value: unknown): ProjectAutomation {
  const source = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const pick = (a: AutomationAction): AutomationLevel => (isLevel(source[a]) ? source[a] : 'ask')
  return { commit: pick('commit'), push: pick('push'), merge: pick('merge') }
}

export const isDefaultAutomation = (a: ProjectAutomation): boolean => AUTOMATION_ACTIONS.every((k) => a[k] === 'ask')

export const automationEnv = (a: ProjectAutomation): string => AUTOMATION_ACTIONS.map((k) => `${k}=${a[k]}`).join(',')

const VERB: Record<AutomationAction, string> = { commit: 'commit', push: 'push', merge: 'merge' }

export function automationInstruction(a: ProjectAutomation): string {
  if (isDefaultAutomation(a)) return ''
  const list = (level: AutomationLevel) => AUTOMATION_ACTIONS.filter((k) => a[k] === level).map((k) => VERB[k])
  const parts: string[] = []
  if (list('never').length) parts.push(`nigdy nie rób: ${list('never').join(', ')}`)
  if (list('auto').length) parts.push(`rób bez pytania: ${list('auto').join(', ')}`)
  if (list('ask').length) parts.push(`zapytaj najpierw o: ${list('ask').join(', ')}`)
  return `Poziomy automatyzacji tego projektu: ${parts.join('; ')}.`
}

export function withAutomation(prompt: string | undefined, a: ProjectAutomation): string | undefined {
  const text = automationInstruction(a)
  if (!prompt || !text || /^[/$]/.test(prompt.trimStart())) return prompt
  return `${prompt} ${text}`
}
