/*
 * Types and pure helpers of "Import and export" in Settings. The archive format is documented in
 * .docs/how-to/import-export.md: a zip with a manifest.json and one JSON file per section. Pure code only, no Node
 * and no DOM, because this file is compiled into both processes. The masking helpers decide what never leaves the
 * machine inside an archive and never reaches the preview of another tool's file.
 *
 * Names that carry a secret in a config file have their values masked whatever they look like; keys that hold the NAME of
 * an environment variable never hold its value. A text that looks like a secret is masked as a whole, a plain text is
 * returned as it is. A JSON value is walked and every string that looks like a secret is masked, and so is every value
 * under a key whose name says it is one; a reference to an environment variable ("${NAME}") is not a secret and stays.
 * In the environment of an MCP entry the names are kept and every value is masked.
 */
import { findSecret } from './additions'

export const EXPORT_FORMAT = 'skribly-export'
export const EXPORT_VERSION = 1

export type ExportSection = 'projects' | 'pipelines' | 'extensions' | 'settings' | 'tasks' | 'usage'

export const EXPORT_SECTIONS: ExportSection[] = ['projects', 'pipelines', 'extensions', 'settings', 'tasks', 'usage']

export const SECTION_FILES: Record<ExportSection, string> = {
  projects: 'projects.json',
  pipelines: 'pipelines.json',
  extensions: 'extensions.json',
  settings: 'settings.json',
  tasks: 'tasks.json',
  usage: 'usage.json'
}

export interface ExportManifest {
  format: typeof EXPORT_FORMAT
  version: number
  appVersion: string
  createdAt: string
  platform: string
  sections: Partial<Record<ExportSection, { file: string; count: number }>>
}

export interface ExportSectionInfo {
  id: ExportSection
  count: number
}

export interface ExportResult {
  file: string
  sections: ExportSectionInfo[]
}

export type ChangeStatus = 'new' | 'differs' | 'same' | 'info' | 'blocked'

export interface TransferChange {
  id: string
  section: ExportSection
  label: string
  detail?: string
  status: ChangeStatus
  note?: string
}

export interface ArchivePreview {
  file: string
  manifest: ExportManifest
  changes: TransferChange[]
}

export type TransferChoice = 'keep' | 'take'

export interface ArchiveApply {
  file: string
  take: string[]
  choices: Record<string, TransferChoice>
}

export interface ArchiveResult {
  applied: number
  skipped: number
  backup?: string
}

export type SourceKind = 'project' | 'preset' | 'extension'

export interface SourceInfo {
  id: string
  name: string
  found: boolean
  detail: string
  docs?: string
}

export interface SourceItem {
  id: string
  kind: SourceKind
  label: string
  detail: string
  from: string
  status: 'new' | 'exists' | 'blocked'
  note?: string
}

export interface SourcePreview {
  source: string
  items: SourceItem[]
  warnings: string[]
}

export interface SourceResult {
  projects: number
  presets: number
  extensions: number
  skipped: string[]
}

export interface SessionPresetPane {
  tab: string
  title: string
  kind: string
  cwd: string
}

export interface SessionPreset {
  id: string
  name: string
  source: string
  folder?: string
  panes: SessionPresetPane[]
}

export const MASK = '••••••'

export const SECRET_NAME =
  /(token|secret|password|passwd|api[_-]?key|apikey|authorization|bearer|credential|private[_-]?key)/i

const NAME_ONLY = new Set(['envVars', 'bearerTokenEnv'])

const SECRET_VALUE = /^(?:\$\{?[A-Za-z_][A-Za-z0-9_]*\}?)$/

export const maskText = (text: string): string => (findSecret(text) ? MASK : text)

export function maskDeep<T>(value: T): T {
  const walk = (v: unknown, key = ''): unknown => {
    if (typeof v === 'string') {
      if (NAME_ONLY.has(key)) return v
      if (SECRET_NAME.test(key) && v && !SECRET_VALUE.test(v)) return MASK
      return maskText(v)
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, key))
    if (v && typeof v === 'object')
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x, k)]))
    return v
  }
  return walk(value) as T
}

export const maskEnv = (env: Record<string, unknown> | undefined): Record<string, string> =>
  Object.fromEntries(Object.keys(env ?? {}).map((k) => [k, MASK]))

export const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
