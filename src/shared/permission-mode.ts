/*
 * The four permission modes of a session: supervised (nothing is changed), accept edits, auto with the agent's own
 * review, and full access. MODES says which of them an agent really has, and only those are offered: a chat runs the
 * agent without a window to ask in, so a mode is a set of flags (src/main/services/agents.ts) and nothing else. An agent
 * without an entry has the two modes of its edit switch; an agent in OWN_RULES has no flag at all and follows its own
 * settings. fitPermissionMode lowers a mode that the agent does not have, for a chat that changed its agent.
 * startingMode is the mode of a new session: auto for the agents whose accept-edits refuses every command.
 */
export const PERMISSION_MODES = ['supervised', 'accept-edits', 'auto', 'full'] as const
export type PermissionMode = (typeof PERMISSION_MODES)[number]

export const DEFAULT_PERMISSION_MODE: PermissionMode = 'accept-edits'

const CLAUDE_FLAG: Record<PermissionMode, string> = {
  supervised: 'default',
  'accept-edits': 'acceptEdits',
  auto: 'auto',
  full: 'bypassPermissions'
}

const MODES: Record<string, readonly PermissionMode[]> = {
  claude: PERMISSION_MODES,
  cursor: PERMISSION_MODES,
  antigravity: PERMISSION_MODES,
  codex: ['supervised', 'accept-edits', 'full']
}

const OWN_RULES = new Set(['opencode', 'amp', 'goose', 'crush', 'kimi'])
const STARTS_IN_AUTO = new Set(['cursor', 'antigravity'])

export const isPermissionMode = (value: unknown): value is PermissionMode =>
  PERMISSION_MODES.includes(value as PermissionMode)

export function normalizePermissionMode(
  value: unknown,
  fallback: PermissionMode = DEFAULT_PERMISSION_MODE
): PermissionMode {
  return isPermissionMode(value) ? value : fallback
}

export const fromAllowEdits = (allow: boolean): PermissionMode => (allow ? 'accept-edits' : 'supervised')

export const allowsEdits = (mode: PermissionMode): boolean => mode !== 'supervised'

export function availableModes(agent?: string): PermissionMode[] {
  return [...((agent && MODES[agent]) || ['supervised', 'accept-edits'])]
}

export const followsOwnRules = (agent?: string): boolean => Boolean(agent && OWN_RULES.has(agent))

export const startingMode = (agent?: string): PermissionMode =>
  agent && STARTS_IN_AUTO.has(agent) ? 'auto' : DEFAULT_PERMISSION_MODE

export function fitPermissionMode(mode: PermissionMode, agent?: string): PermissionMode {
  const rank = PERMISSION_MODES.indexOf(mode)
  return availableModes(agent).findLast((m) => PERMISSION_MODES.indexOf(m) <= rank) ?? 'supervised'
}

export function claudePermissionFlag(mode: PermissionMode): string {
  return CLAUDE_FLAG[mode]
}

export function nextPermissionMode(current: PermissionMode, agent?: string): PermissionMode {
  const list = availableModes(agent)
  const i = list.indexOf(normalizePermissionMode(current, list[0] || DEFAULT_PERMISSION_MODE))
  return list[(i + 1) % list.length] || DEFAULT_PERMISSION_MODE
}

export function resolvePermissionMode(
  raw: { permissionMode?: unknown; allowEdits?: unknown } | undefined,
  fallback: PermissionMode = DEFAULT_PERMISSION_MODE
): PermissionMode {
  if (isPermissionMode(raw?.permissionMode)) return raw.permissionMode
  if (typeof raw?.allowEdits === 'boolean') return fromAllowEdits(raw.allowEdits)
  return fallback
}
