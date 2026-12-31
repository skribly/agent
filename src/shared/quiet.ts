/*
 * Rules of quiet notifications, shared by the main process, the settings screen and the tests.
 *
 * An operating-system notification must respect attention: it is shown only when the person cannot see the session,
 * never for a session on the screen of a focused window, never for a muted agent or project, and without a sound unless
 * the person switched the sound on. Notices that come close together are folded into one. Everything here is pure and
 * takes the time as an argument, so every case is tested with a fixed clock and without Electron.
 * Settings: the sound is off until the person switches it on; muted agents (also `custom:<id>`) and muted projects
 * never notify; the master switch of notifications, whether a window has the focus, whether the pane is on screen, and
 * the agent (or `shell`) of the session are the inputs of the decision. Notices closer than FOLD_MS to the first one are
 * folded; a newer notice of a session replaces the older one; the notification is due FOLD_MS after the oldest held
 * notice; notices that no longer wait are dropped before showing, and nothing is shown while the window is open.
 * A message from the tracker (status message) and a command that keeps failing (status retry) know themselves whether they
 * still wait, and give way to a held notice of their session.
 * Stored settings that are not well formed fall back to the quiet default.
 */

export interface QuietSettings {
  sound: boolean
  mutedAgents: string[]
  mutedProjects: string[]
}

export const DEFAULT_QUIET: QuietSettings = { sound: false, mutedAgents: [], mutedProjects: [] }

export const FOLD_MS = 4000

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string' && v.length > 0))] : []

export function normalizeQuiet(value: unknown): QuietSettings {
  const raw = value && typeof value === 'object' ? (value as Partial<QuietSettings>) : {}
  return { sound: raw.sound === true, mutedAgents: ids(raw.mutedAgents), mutedProjects: ids(raw.mutedProjects) }
}

export interface NoticeContext {
  enabled: boolean
  windowFocused: boolean
  paneVisible: boolean
  agent?: string
  projectId?: string
  quiet: QuietSettings
}

export type NoticeVerdict = { show: true } | { show: false; reason: 'disabled' | 'muted' | 'watching' }

export function decideNotice(ctx: NoticeContext): NoticeVerdict {
  if (!ctx.enabled) return { show: false, reason: 'disabled' }
  if (ctx.agent && ctx.quiet.mutedAgents.includes(ctx.agent)) return { show: false, reason: 'muted' }
  if (ctx.projectId && ctx.quiet.mutedProjects.includes(ctx.projectId)) return { show: false, reason: 'muted' }
  if (ctx.windowFocused && ctx.paneVisible) return { show: false, reason: 'watching' }
  return { show: true }
}

export interface Notice {
  id: string
  title: string
  status: 'blocked' | 'done' | 'message' | 'retry'
  waits?: () => boolean
}

export interface FoldState {
  since: number
  held: Notice[]
}

export type Folder = FoldState | undefined

export function hold(state: Folder, notice: Notice, now: number): FoldState {
  if (state && (notice.status === 'message' || notice.status === 'retry') && state.held.some((n) => n.id === notice.id))
    return state
  const held = (state?.held ?? []).filter((n) => n.id !== notice.id)
  return { since: state?.since ?? now, held: [...held, notice] }
}

export const dueAt = (state: FoldState): number => state.since + FOLD_MS

export type Shown = { kind: 'single'; notice: Notice } | { kind: 'folded'; count: number }

export function fold(held: Notice[]): Shown | undefined {
  if (!held.length) return undefined
  if (held.length === 1) return { kind: 'single', notice: held[0] }
  return { kind: 'folded', count: held.length }
}

export function release(
  state: Folder,
  now: number,
  stillWaits: (id: string) => boolean = () => true
): Shown | undefined {
  if (!state || now < dueAt(state)) return undefined
  return fold(state.held.filter((n) => stillWaits(n.id)))
}
