/*
 * The four permission modes of a session: supervised (the person is asked), accept edits, auto with the
 * agent's own review, and full access. Auto is only offered when the agent actually has that mode, which of
 * the bundled agents only Antigravity does; for the others the control stays visible but unavailable. Claude Code maps the other
 * three onto --permission-mode (default, acceptEdits, bypassPermissions). Agents that only have a boolean
 * edit switch treat supervised as read-only and accept-edits or full as edits. Nothing here talks to a
 * process or the DOM.
 */
export const PERMISSION_MODES = ['supervised', 'accept-edits', 'auto', 'full'] as const
export type PermissionMode = (typeof PERMISSION_MODES)[number]

export const DEFAULT_PERMISSION_MODE: PermissionMode = 'accept-edits'

const CLAUDE_FLAG: Record<PermissionMode, string | undefined> = {
  supervised: 'default',
  'accept-edits': 'acceptEdits',
  auto: undefined,
  full: 'bypassPermissions'
}

const WITH_AUTO = new Set(['antigravity'])
const WITH_FULL = new Set(['claude'])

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
  const list: PermissionMode[] = ['supervised', 'accept-edits']
  if (agent && WITH_AUTO.has(agent)) list.push('auto')
  if (agent && WITH_FULL.has(agent)) list.push('full')
  return list
}

export const modeAvailable = (mode: PermissionMode, agent?: string): boolean => availableModes(agent).includes(mode)

export function claudePermissionFlag(mode: PermissionMode): string {
  return CLAUDE_FLAG[mode] ?? 'acceptEdits'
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
