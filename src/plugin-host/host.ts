/*
 * The plugin host: the side of the protocol that runs inside the plugin's own process (the hidden sandboxed window of
 * .docs/adr/0003-plugin-code-in-a-sandboxed-renderer.md in the app, an in-memory port in tests). On activate it loads
 * the plugin's entry through the loader it was given (a dynamic import from the plugin's scheme in the window, from a
 * file in tests), so this file imports nothing from Node and runs in a page. It takes the entry's default export
 * (the object of `definePlugin`), builds the PluginContext of src/shared/plugin-sdk.ts whose every call is a message
 * to the app, answered by the broker there, and reports the handlers activate returned. It then runs each handler the
 * app invokes and sends back its result or its error message; a failing activate or a missing handler is reported,
 * never thrown into the app. `t` reads the language texts the app sent and fills `{name}` placeholders.
 */
import type { PluginContext, PluginHandlers, PluginModule } from '@shared/plugin-sdk'
import {
  emptyHandlers,
  HANDLER_KINDS,
  type ContextCall,
  type FromHost,
  type Port,
  type ToHost
} from '@shared/plugin-host-protocol'

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void }
type AnyHandler = (input?: unknown) => unknown

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const fill = (template: string, vars: Record<string, string | number> = {}): string =>
  template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in vars ? String(vars[key]) : whole))

function isModule(value: unknown): value is PluginModule {
  return typeof value === 'object' && value !== null && typeof (value as PluginModule).activate === 'function'
}

export type EntryLoader = (main: string) => Promise<{ default?: unknown }>

export function runPluginHost(port: Port<FromHost, ToHost>, load: EntryLoader): void {
  let next = 0
  const pending = new Map<number, Pending>()
  let handlers: PluginHandlers = {}
  let plugin: PluginModule | undefined

  const call = (name: ContextCall, args: unknown[]): Promise<unknown> =>
    new Promise((resolve, reject) => {
      next += 1
      pending.set(next, { resolve, reject })
      port.post({ type: 'call', id: next, call: name, args })
    })

  const contextOf = (start: Extract<ToHost, { type: 'activate' }>): PluginContext => ({
    name: start.name,
    apiVersion: start.apiVersion,
    language: start.language,
    files: {
      read: async (file) => (await call('files.read', [file])) as string,
      write: async (file, text) => void (await call('files.write', [file, text]))
    },
    net: { fetch: async (url, init) => (await call('http', [url, init ?? {}])) as never },
    programs: {
      run: async (program, args, options) => (await call('programs.run', [program, args, options ?? {}])) as never
    },
    t: (key, vars) => fill(start.texts[key] ?? key, vars),
    log: (level, text) => void call('log', [level, text]).catch(() => undefined)
  })

  const activate = async (start: Extract<ToHost, { type: 'activate' }>): Promise<void> => {
    try {
      const loaded = await load(start.main)
      if (!isModule(loaded.default)) throw new Error('the entry file does not export a plugin made with definePlugin')
      plugin = loaded.default
      handlers = (await plugin.activate(contextOf(start))) ?? {}
      const reported = emptyHandlers()
      for (const kind of HANDLER_KINDS)
        reported[kind] = Object.entries(handlers[kind] ?? {})
          .filter(([, handler]) => typeof handler === 'function')
          .map(([key]) => key)
      port.post({ type: 'ready', handlers: reported })
    } catch (error) {
      port.post({ type: 'failed', error: message(error) })
    }
  }

  const invoke = async (order: Extract<ToHost, { type: 'invoke' }>): Promise<void> => {
    const handler = (handlers[order.kind] as Record<string, AnyHandler> | undefined)?.[order.key]
    if (typeof handler !== 'function') {
      port.post({ type: 'result', id: order.id, ok: false, error: `no handler for ${order.kind}.${order.key}` })
      return
    }
    try {
      port.post({ type: 'result', id: order.id, ok: true, value: (await handler(order.input)) ?? null })
    } catch (error) {
      port.post({ type: 'result', id: order.id, ok: false, error: message(error) })
    }
  }

  port.onMessage((incoming) => {
    if (incoming.type === 'activate') void activate(incoming)
    else if (incoming.type === 'invoke') void invoke(incoming)
    else if (incoming.type === 'answer') {
      const waiting = pending.get(incoming.id)
      pending.delete(incoming.id)
      if (waiting && incoming.ok) waiting.resolve(incoming.value)
      else if (waiting && !incoming.ok) waiting.reject(new Error(incoming.error))
    } else if (incoming.type === 'stop')
      void Promise.resolve(plugin?.deactivate?.())
        .catch(() => undefined)
        .then(() => port.post({ type: 'stopped' }))
  })
}
