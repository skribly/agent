/*
 * The messages between the app and a plugin host (.docs/adr/0002-plugin-api.md). The app activates the plugin with
 * its entry file, its name, the API version, the language and its language texts; the host answers with the handlers
 * the plugin returned, then forwards every context call of the plugin (files, network, programs, log) to the app and
 * waits for the app's answer; the app invokes a handler by its kind and id and gets the result. The messages are
 * plain JSON-safe objects, so the same protocol runs over an Electron utility process port and over an in-memory
 * pair in tests. declaredHandlers keeps only the handlers the manifest declares and names the others, so a plugin
 * cannot answer for something it did not declare.
 */
import type { PluginContributions } from '@shared/plugin-api'

export const HANDLER_KINDS = [
  'commands',
  'taskHooks',
  'trackerHooks',
  'pipelineSteps',
  'auditRules',
  'statusItems'
] as const
export type HandlerKind = (typeof HANDLER_KINDS)[number]
export type HandlerMap = Record<HandlerKind, string[]>

export const CONTEXT_CALLS = ['files.read', 'files.write', 'http', 'programs.run', 'log'] as const
export type ContextCall = (typeof CONTEXT_CALLS)[number]

export type ToHost =
  | {
      type: 'activate'
      main: string
      name: string
      apiVersion: string
      language: string
      texts: Record<string, string>
    }
  | { type: 'answer'; id: number; ok: true; value: unknown }
  | { type: 'answer'; id: number; ok: false; error: string }
  | { type: 'invoke'; id: number; kind: HandlerKind; key: string; input: unknown }
  | { type: 'stop' }

export type FromHost =
  | { type: 'ready'; handlers: HandlerMap }
  | { type: 'failed'; error: string }
  | { type: 'call'; id: number; call: ContextCall; args: unknown[] }
  | { type: 'result'; id: number; ok: true; value: unknown }
  | { type: 'result'; id: number; ok: false; error: string }
  | { type: 'stopped' }

export interface Port<Out, In> {
  post(message: Out): void
  onMessage(listener: (message: In) => void): void
}

export function emptyHandlers(): HandlerMap {
  return {
    commands: [],
    taskHooks: [],
    trackerHooks: [],
    pipelineSteps: [],
    auditRules: [],
    statusItems: []
  }
}

const declaredKeys = (contributes: PluginContributions, kind: HandlerKind): string[] =>
  kind === 'taskHooks' || kind === 'trackerHooks'
    ? contributes[kind].map((hook) => hook.event)
    : contributes[kind].map((item) => item.id)

export function declaredHandlers(
  contributes: PluginContributions,
  reported: HandlerMap
): { handlers: HandlerMap; undeclared: string[] } {
  const handlers = emptyHandlers()
  const undeclared: string[] = []
  for (const kind of HANDLER_KINDS) {
    const allowed = new Set(declaredKeys(contributes, kind))
    for (const key of reported[kind] ?? []) {
      if (allowed.has(key)) handlers[kind].push(key)
      else undeclared.push(`${kind}.${key}`)
    }
  }
  return { handlers, undeclared }
}
