/*
 * What the interface sees of a plugin of the extension API (.docs/adr/0005-extension-runtime-and-review.md): its name,
 * the typed manifest or the problems that keep it from loading, whether the person enabled it, whether it changed
 * since then, what was granted, whether it runs now, its last error and its last log lines (its own lines and every
 * refusal of the broker); the review adds the git tree id of the state it shows (enabling sends it back), the change
 * since the last enabled commit, the folder's history and the run of the plugin's own tests with the protection it ran
 * under (the macOS sandbox profile, bubblewrap, or none and why); a page of a plugin is a view or a settings section,
 * placed by the rectangle of its area in CSS pixels. Types only, shared by both processes.
 */
import type { PluginManifest, PluginPermission } from './plugin-api'

export interface ExtPluginLog {
  at: string
  level: 'info' | 'warn' | 'error'
  message: string
}

export interface ExtPluginCommit {
  sha: string
  date: string
  subject: string
  enabled: boolean
}

export interface ExtPluginReview {
  name: string
  tree: string
  diff: string
  cut: boolean
  base?: string
  history: ExtPluginCommit[]
}

export type PluginPageKind = 'views' | 'settings'

export interface PluginPageRect {
  x: number
  y: number
  width: number
  height: number
}

export type SandboxKind = 'macos' | 'bubblewrap' | 'none'

export type NoSandboxReason = 'windows' | 'missing' | 'broken' | 'unsupported'

export interface SandboxInfo {
  kind: SandboxKind
  reason?: NoSandboxReason
}

export interface ExtPluginTestRun {
  command: string
  code: number
  output: string
  sandbox: SandboxInfo
  timedOut?: boolean
}

export interface ExtPluginInfo {
  name: string
  ok: boolean
  problems: string[]
  manifest?: PluginManifest
  enabled: boolean
  changed: boolean
  granted: PluginPermission[]
  running: boolean
  error?: string
  log: ExtPluginLog[]
  incompatible?: string
  hidden?: string[]
}
