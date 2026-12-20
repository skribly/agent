/*
 * The agent state hooks, shared by the main process and the renderer: which hook events Skribly adds for each agent, the
 * pane state each event means, the payload the hook script sends to the local endpoint, and the edit of the `hooks` key
 * of the agent's settings file. A prompt sent or a finished tool means working (Claude Code UserPromptSubmit and
 * PostToolUse, Gemini CLI BeforeAgent and AfterTool, Codex UserPromptSubmit and PostToolUse), a notification or a
 * permission request means waiting for you unless it is Claude Code's idle reminder, and the end of the agent loop or an
 * interrupt means the turn is done (Claude Code and Codex Stop, Gemini CLI AfterAgent, Codex Interrupt). Each entry
 * carries the agent's own timeout unit (seconds for Claude Code and Codex, milliseconds for Gemini CLI); Codex entries
 * run in the background (async, at most 3 s, the limit of its Interrupt event), so they never hold a turn up. Skribly's entries
 * are recognised by the script name in their command, so adding twice changes nothing and removing takes out only those
 * entries.
 */

export type HookState = 'working' | 'blocked' | 'done'
export type HookKind = 'idle' | 'attention'
export type HookStatus = 'none' | 'installed' | 'partial'

export const HOOK_SCRIPT = 'skribly-state.mjs'
export const HOOK_AGENTS = ['claude', 'gemini', 'codex', 'cursor'] as const
export type HookAgent = (typeof HOOK_AGENTS)[number]
export const HOOK_AGENT_NAMES: Record<HookAgent, string> = {
  claude: 'Claude Code',
  gemini: 'Gemini CLI',
  codex: 'Codex',
  cursor: 'Cursor'
}

const WORKING = ['UserPromptSubmit', 'PostToolUse', 'BeforeAgent', 'AfterTool'] as const
const BLOCKED = ['Notification', 'PermissionRequest'] as const
const DONE = ['Stop', 'AfterAgent', 'Interrupt'] as const
export const HOOK_EVENTS = [...WORKING, ...BLOCKED, ...DONE] as const
export type HookEvent = (typeof HOOK_EVENTS)[number]

export const AGENT_HOOK_EVENTS: Record<HookAgent, readonly HookEvent[]> = {
  claude: ['UserPromptSubmit', 'PostToolUse', 'Notification', 'Stop'],
  gemini: ['BeforeAgent', 'AfterTool', 'Notification', 'AfterAgent'],
  codex: ['UserPromptSubmit', 'PostToolUse', 'PermissionRequest', 'Stop', 'Interrupt'],
  cursor: ['UserPromptSubmit', 'PostToolUse', 'PermissionRequest', 'Stop']
}

const HANDLER: Record<HookAgent, Record<string, unknown>> = {
  claude: { timeout: 5 },
  gemini: { name: 'skribly-state', timeout: 5000 },
  codex: { timeout: 3, async: true },
  cursor: { timeout: 5 }
}

export const HOOK_BODY_MAX = 4096

export interface HookPayload {
  terminal: string
  event: HookEvent
  kind?: HookKind
}

export interface AgentHookView {
  status: HookStatus
  file: string
}

export interface AgentHooksState {
  agents: Record<HookAgent, AgentHookView>
  nodeAvailable: boolean
  listening: boolean
}

export type AgentHooksAction = 'state' | 'install' | 'remove'

export function hookState(event: HookEvent, kind?: HookKind): HookState | undefined {
  if ((WORKING as readonly string[]).includes(event)) return 'working'
  if ((BLOCKED as readonly string[]).includes(event)) return kind === 'idle' ? undefined : 'blocked'
  return 'done'
}

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

export function parseHookPayload(value: unknown): HookPayload | undefined {
  if (!isRecord(value)) return undefined
  const { terminal, event, kind } = value
  if (typeof terminal !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(terminal)) return undefined
  if (!(HOOK_EVENTS as readonly unknown[]).includes(event)) return undefined
  if (kind !== undefined && kind !== 'idle' && kind !== 'attention') return undefined
  return { terminal, event: event as HookEvent, ...(kind ? { kind } : {}) }
}

const isOurs = (group: unknown): boolean =>
  isRecord(group) &&
  Array.isArray(group.hooks) &&
  group.hooks.some((h) => isRecord(h) && typeof h.command === 'string' && h.command.includes(HOOK_SCRIPT))

export const hookCommand = (base: string, event: HookEvent): string => `${base} ${event}`

export function withAgentHooks(agent: HookAgent, hooks: unknown, base: string): Record<string, unknown> {
  const out: Record<string, unknown> = isRecord(hooks) ? { ...hooks } : {}
  for (const event of AGENT_HOOK_EVENTS[agent]) {
    const kept = (Array.isArray(out[event]) ? (out[event] as unknown[]) : []).filter((g) => !isOurs(g))
    out[event] = [...kept, { hooks: [{ type: 'command', command: hookCommand(base, event), ...HANDLER[agent] }] }]
  }
  return out
}

export function withoutAgentHooks(hooks: unknown): Record<string, unknown> | undefined {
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

export function agentHooksStatus(agent: HookAgent, hooks: unknown, base: string): HookStatus {
  if (!isRecord(hooks)) return 'none'
  const events = AGENT_HOOK_EVENTS[agent]
  const present = events.filter((event) =>
    (Array.isArray(hooks[event]) ? (hooks[event] as unknown[]) : []).some(
      (g) =>
        isRecord(g) &&
        Array.isArray(g.hooks) &&
        g.hooks.some((h) => isRecord(h) && h.command === hookCommand(base, event))
    )
  )
  if (present.length === events.length) return 'installed'
  const any = Object.values(hooks).some((groups) => Array.isArray(groups) && groups.some(isOurs))
  return any ? 'partial' : 'none'
}
