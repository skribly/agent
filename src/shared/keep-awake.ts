/*
 * Pure rule for keeping the computer awake while agents work: it is kept awake only when the setting is on and at
 * least one session is working or starting.
 */
export function shouldKeepAwake(enabled: boolean, statuses: readonly string[], busyChats: number): boolean {
  if (!enabled) return false
  return busyChats > 0 || statuses.some((s) => s === 'working' || s === 'starting')
}
