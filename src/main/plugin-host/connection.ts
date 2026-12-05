/*
 * The app's side of the plugin host protocol (src/shared/plugin-host-protocol.ts) over one port: it sends activate,
 * answers every context call of the plugin through the broker, keeps only the handlers the manifest declares and
 * runs them on request. Activation and every handler have a time limit, so a plugin that hangs cannot hold the app;
 * a plugin that fails, stops or does not answer in time rejects what waits on it with the reason. No Electron import:
 * the runtime hands in the port of a hidden window and the tests an in-memory pair with the host of src/plugin-host.
 */
import type { PluginManifest } from '@shared/plugin-api'
import {
  declaredHandlers,
  type ContextCall,
  type FromHost,
  type HandlerKind,
  type HandlerMap,
  type Port,
  type ToHost
} from '@shared/plugin-host-protocol'

export const ACTIVATE_TIMEOUT_MS = 15_000
export const INVOKE_TIMEOUT_MS = 30_000
export const STOP_TIMEOUT_MS = 3_000

export type Broker = (call: ContextCall, args: unknown[]) => Promise<unknown>

export interface ConnectOptions {
  manifest: PluginManifest
  main: string
  language: string
  texts: Record<string, string>
  apiVersion: string
  broker: Broker
  activateTimeoutMs?: number
  invokeTimeoutMs?: number
}

export interface PluginConnection {
  ready: Promise<{ handlers: HandlerMap; undeclared: string[] }>
  invoke(kind: HandlerKind, key: string, input?: unknown): Promise<unknown>
  stop(): Promise<void>
  failed(): string | undefined
}

type Waiting = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export function connectPlugin(port: Port<ToHost, FromHost>, options: ConnectOptions): PluginConnection {
  const invokeTimeout = options.invokeTimeoutMs ?? INVOKE_TIMEOUT_MS
  const waiting = new Map<number, Waiting>()
  let next = 0
  let failure: string | undefined
  let handlers: HandlerMap | undefined
  let onStopped: (() => void) | undefined

  const fail = (reason: string): void => {
    failure ??= reason
    for (const [id, entry] of waiting) {
      clearTimeout(entry.timer)
      entry.reject(new Error(reason))
      waiting.delete(id)
    }
  }

  let settle: { resolve: (value: { handlers: HandlerMap; undeclared: string[] }) => void; reject: (e: Error) => void }
  const ready = new Promise<{ handlers: HandlerMap; undeclared: string[] }>((resolve, reject) => {
    settle = { resolve, reject }
  })
  ready.catch(() => undefined)
  const activateTimer = setTimeout(() => {
    const reason = 'the plugin did not start in time'
    fail(reason)
    settle.reject(new Error(reason))
  }, options.activateTimeoutMs ?? ACTIVATE_TIMEOUT_MS)

  port.onMessage((message) => {
    if (message.type === 'ready') {
      clearTimeout(activateTimer)
      if (handlers || failure) return
      const checked = declaredHandlers(options.manifest.contributes, message.handlers)
      handlers = checked.handlers
      settle.resolve(checked)
    } else if (message.type === 'failed') {
      clearTimeout(activateTimer)
      fail(message.error)
      settle.reject(new Error(message.error))
    } else if (message.type === 'call') {
      options.broker(message.call, message.args).then(
        (value) => port.post({ type: 'answer', id: message.id, ok: true, value: value ?? null }),
        (error: unknown) => port.post({ type: 'answer', id: message.id, ok: false, error: errorText(error) })
      )
    } else if (message.type === 'result') {
      const entry = waiting.get(message.id)
      if (!entry) return
      waiting.delete(message.id)
      clearTimeout(entry.timer)
      if (message.ok) entry.resolve(message.value)
      else entry.reject(new Error(message.error))
    } else if (message.type === 'stopped') onStopped?.()
  })

  port.post({
    type: 'activate',
    main: options.main,
    name: options.manifest.name,
    apiVersion: options.apiVersion,
    language: options.language,
    texts: options.texts
  })

  return {
    ready,
    failed: () => failure,
    async invoke(kind, key, input = null) {
      const { handlers: live } = await ready
      if (failure) throw new Error(failure)
      if (!live[kind].includes(key)) throw new Error(`the plugin has no declared handler ${kind}.${key}`)
      next += 1
      const id = next
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(id)
          reject(new Error(`${kind}.${key} did not answer within ${Math.round(invokeTimeout / 1000)} s`))
        }, invokeTimeout)
        waiting.set(id, { resolve, reject, timer })
        port.post({ type: 'invoke', id, kind, key, input })
      })
    },
    stop: () =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(done, STOP_TIMEOUT_MS)
        function done(): void {
          clearTimeout(timer)
          clearTimeout(activateTimer)
          fail('the plugin was stopped')
          resolve()
        }
        onStopped = done
        port.post({ type: 'stop' })
      })
  }
}
