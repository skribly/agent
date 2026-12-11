/*
 * The agent state hooks, shared by the main process and the renderer: which Claude Code hook events Skribly adds, the
 * pane state each event means, the payload the hook script sends to the local endpoint, and the edit of the `hooks`
 * key of Claude Code's settings.json. UserPromptSubmit and PostToolUse mean working, Notification means waiting for you
 * unless it is Claude Code's idle reminder, and Stop means the turn is done. Skribly's entries are recognised by the
 * script name in their command, so adding twice changes nothing and removing takes out only those entries.
 */

export type HookState = 'working' | 'blocked' | 'done'
export type HookKind = 'idle' | 'attention'

export const HOOK_SCRIPT = 'skribly-state.mjs'
export const CLAUDE_HOOK_EVENTS = ['UserPromptSubmit', 'PostToolUse', 'Notification', 'Stop'] as const
export type ClaudeHookEvent = (typeof CLAUDE_HOOK_EVENTS)[number]
export const HOOK_TIMEOUT_S = 5
export const HOOK_BODY_MAX = 4096

export interface HookPayload {
  terminal: string
  event: ClaudeHookEvent
  kind?: HookKind
}

export interface AgentHooksState {
  claude: 'none' | 'installed' | 'partial'
  settingsFile: string
  nodeAvailable: boolean
  listening: boolean
}

export type AgentHooksAction = 'state' | 'install' | 'remove'

export function hookState(event: ClaudeHookEvent, kind?: HookKind): HookState | undefined {
  if (event === 'UserPromptSubmit' || event === 'PostToolUse') return 'working'
  if (event === 'Notification') return kind === 'idle' ? undefined : 'blocked'
  return 'done'
}

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

export function parseHookPayload(value: unknown): HookPayload | undefined {
  if (!isRecord(value)) return undefined
  const { terminal, event, kind } = value
  if (typeof terminal !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(terminal)) return undefined
  if (!(CLAUDE_HOOK_EVENTS as readonly unknown[]).includes(event)) return undefined
  if (kind !== undefined && kind !== 'idle' && kind !== 'attention') return undefined
  return { terminal, event: event as ClaudeHookEvent, ...(kind ? { kind } : {}) }
}

const isOurs = (group: unknown): boolean =>
  isRecord(group) &&
  Array.isArray(group.hooks) &&
  group.hooks.some((h) => isRecord(h) && typeof h.command === 'string' && h.command.includes(HOOK_SCRIPT))

export const hookCommand = (base: string, event: ClaudeHookEvent): string => `${base} ${event}`

export function withClaudeHooks(hooks: unknown, base: string): Record<string, unknown> {
  const out: Record<string, unknown> = isRecord(hooks) ? { ...hooks } : {}
  for (const event of CLAUDE_HOOK_EVENTS) {
    const kept = (Array.isArray(out[event]) ? (out[event] as unknown[]) : []).filter((g) => !isOurs(g))
    out[event] = [...kept, { hooks: [{ type: 'command', command: hookCommand(base, event), timeout: HOOK_TIMEOUT_S }] }]
  }
  return out
}

export function withoutClaudeHooks(hooks: unknown): Record<string, unknown> | undefined {
  if (!isRecord(hooks)) return undefined
  const out: Record<string, unknown> = {}
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) {
      out[event] = groups
      continue
    }
    const kept = groups.filter((g) => !isOurs(g))
    if (kept.length) out[event] = kept
  }
  return Object.keys(out).length ? out : undefined
}

export function claudeHooksStatus(hooks: unknown, base: string): AgentHooksState['claude'] {
  if (!isRecord(hooks)) return 'none'
  const present = CLAUDE_HOOK_EVENTS.filter((event) =>
    (Array.isArray(hooks[event]) ? (hooks[event] as unknown[]) : []).some(
      (g) =>
        isRecord(g) &&
        Array.isArray(g.hooks) &&
        g.hooks.some((h) => isRecord(h) && h.command === hookCommand(base, event))
    )
  )
  if (present.length === CLAUDE_HOOK_EVENTS.length) return 'installed'
  const any = Object.values(hooks).some((groups) => Array.isArray(groups) && groups.some(isOurs))
  return any ? 'partial' : 'none'
}
