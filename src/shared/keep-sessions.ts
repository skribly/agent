/*
 * Terminals that survive a restart. With the setting "Keep agents running through restarts" a local pane runs inside a
 * tmux session on a tmux server of its own (the socket "skribly", never the person's default one). Quitting the app only
 * detaches from those sessions; the next start attaches to the ones that are still alive instead of starting anything,
 * and closing a pane ends its session. This module holds the pure parts: the session name, the tmux command lines, the
 * environment names that must be copied into a session (names only, never values) and the reading of `tmux list-sessions`.
 */

export const TMUX_SOCKET = 'skribly'
export const KEPT_PREFIX = 'skribly-'

const SESSION_ID = /^[\w-]{4,64}$/

export const keptName = (id: string): string => `${KEPT_PREFIX}${id}`

export const keptId = (name: string): string | undefined =>
  name.startsWith(KEPT_PREFIX) && SESSION_ID.test(name.slice(KEPT_PREFIX.length))
    ? name.slice(KEPT_PREFIX.length)
    : undefined

const DEFAULT_UPDATE_ENV = [
  'DISPLAY',
  'KRB5CCNAME',
  'SSH_ASKPASS',
  'SSH_AUTH_SOCK',
  'SSH_AGENT_PID',
  'SSH_CONNECTION',
  'WINDOWID',
  'XAUTHORITY'
]

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

export function updateEnvironment(names: string[]): string {
  return [
    ...new Set([...DEFAULT_UPDATE_ENV, 'PATH', 'TERM', 'COLORTERM', ...names.filter((n) => ENV_NAME.test(n))])
  ].join(' ')
}

export function tmuxBase(): string[] {
  return ['-L', TMUX_SOCKET, '-f', '/dev/null']
}

export function tmuxServerSetup(names: string[]): string[] {
  return [
    ...tmuxBase(),
    'start-server',
    ';',
    'set-option',
    '-g',
    'exit-empty',
    'off',
    ';',
    'set-option',
    '-g',
    'status',
    'off',
    ';',
    'set-option',
    '-g',
    'update-environment',
    updateEnvironment(names)
  ]
}

export function tmuxAttach(id: string, cwd: string): string[] {
  return [...tmuxBase(), 'new-session', '-A', '-s', keptName(id), '-c', cwd]
}

export const tmuxHas = (id: string): string[] => [...tmuxBase(), 'has-session', '-t', `=${keptName(id)}`]

export const tmuxKill = (id: string): string[] => [...tmuxBase(), 'kill-session', '-t', `=${keptName(id)}`]

export const tmuxList = (): string[] => [...tmuxBase(), 'list-sessions', '-F', '#{session_name}']

export function parseKept(output: string): string[] {
  return output
    .split('\n')
    .map((l) => keptId(l.trim()))
    .filter((id): id is string => Boolean(id))
}
