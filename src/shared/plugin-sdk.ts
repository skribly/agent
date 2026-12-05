/*
 * The SDK side of the extension API, version 1 (.docs/adr/0002-plugin-api.md): what a plugin's entry file exports and
 * what it gets from the app. The entry exports `definePlugin({ activate })`; the app calls activate once with a
 * PluginContext and the plugin answers with the handlers for what its manifest contributes: a command by its id, a
 * task or tracker hook by its event, a pipeline step and an audit rule by their ids, a status item that returns its
 * text. The context reaches the app only through brokered calls that the app checks against the declared permissions
 * (src/shared/plugin-permissions.ts): files inside the plugin's folder, https requests to declared hosts, declared
 * programs with arguments and no shell, the plugin's own language texts and a log. Handler ids are typed by the
 * manifest when a plugin passes it, so an id the manifest does not declare is a type error. Views and settings
 * sections render from the plugin's files in a sandboxed frame and languages are files, so they need no handler.
 * These types are what `@skribly/agent-plugin` will publish; nothing here runs.
 */
import type { AuditSeverity, PluginManifest, TaskEvent, TrackerEvent } from './plugin-api'

export interface PluginResponse {
  status: number
  headers: Record<string, string>
  text: string
}

export interface ProgramResult {
  code: number
  stdout: string
  stderr: string
}

export interface PluginContext {
  readonly name: string
  readonly apiVersion: string
  readonly language: string
  files: {
    read(path: string): Promise<string>
    write(path: string, text: string): Promise<void>
  }
  net: {
    fetch(
      url: string,
      init?: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; headers?: Record<string, string>; body?: string }
    ): Promise<PluginResponse>
  }
  programs: {
    run(program: string, args: string[], options?: { cwd?: string; timeoutMs?: number }): Promise<ProgramResult>
  }
  t(key: string, vars?: Record<string, string | number>): string
  log(level: 'info' | 'warn' | 'error', message: string): void
}

export interface TaskInfo {
  id: string
  title: string
  stage: string
  project: string
}

export interface TrackerInfo {
  tracker: string
  key: string
  title: string
}

export interface AuditFinding {
  file: string
  line: number
  message: string
  severity?: AuditSeverity
}

type Ids<T> = T extends ReadonlyArray<{ id: infer I }> ? I : never
type Events<T> = T extends ReadonlyArray<{ event: infer E }> ? E : never

type Declared<M, K extends keyof PluginManifest['contributes'], Fallback> = M extends {
  contributes: Record<K, infer L>
}
  ? K extends 'taskHooks' | 'trackerHooks'
    ? Events<L>
    : Ids<L>
  : Fallback

export interface PluginHandlers<M = PluginManifest> {
  commands?: Partial<Record<Declared<M, 'commands', string> & string, () => Promise<void> | void>>
  taskHooks?: Partial<Record<Declared<M, 'taskHooks', TaskEvent> & TaskEvent, (task: TaskInfo) => Promise<void> | void>>
  trackerHooks?: Partial<
    Record<Declared<M, 'trackerHooks', TrackerEvent> & TrackerEvent, (item: TrackerInfo) => Promise<void> | void>
  >
  pipelineSteps?: Partial<
    Record<
      Declared<M, 'pipelineSteps', string> & string,
      (input: { project: string }) => Promise<{ ok: boolean; summary: string }>
    >
  >
  auditRules?: Partial<
    Record<
      Declared<M, 'auditRules', string> & string,
      (input: { project: string; files: string[] }) => Promise<AuditFinding[]>
    >
  >
  statusItems?: Partial<Record<Declared<M, 'statusItems', string> & string, () => Promise<string> | string>>
}

export interface PluginModule<M = PluginManifest> {
  activate(context: PluginContext): Promise<PluginHandlers<M>> | PluginHandlers<M>
  deactivate?(): Promise<void> | void
}

export function definePlugin<const M = PluginManifest>(plugin: PluginModule<M>, _manifest?: M): PluginModule<M> {
  return plugin
}
