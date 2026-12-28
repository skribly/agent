/*
 * Provides the typed renderer API over the Electron preload bridge or demo mock.
 * It is used by UI modules to invoke main-process operations and subscribe to events.
 *
 * The interface calls the main process through window.skribly (preload). Opened in a plain browser
 * (developer preview, README screenshots) it uses the demo data of ./mock, without Electron, and demo events
 * stand in for those of the main process. Electron wraps an error from the main process as "Error invoking
 * remote method ...: Error: text", so the text is unwrapped.
 */

import type { Api, ApiMethod, EventName, Events } from '@shared/types'
import type * as MockModule from './mock'

interface Bridge {
  invoke: (method: string, ...args: unknown[]) => Promise<unknown>
  on: (listener: (name: string, payload: unknown) => void) => () => void
  pathForFile: (file: File) => string
  dragFile?: (projectId: string, file: string) => void
  setZoomFactor: (factor: number) => void
  platform: string
}

declare global {
  interface Window {
    skribly?: Bridge
  }
}

type Listener = (name: string, payload: unknown) => void
const listeners = new Set<Listener>()
let mockModule: Promise<typeof MockModule> | undefined

export const isDemo = !window.skribly

if (window.skribly) {
  window.skribly.on((name, payload) => listeners.forEach((l) => l(name, payload)))
}

export function emitLocal<K extends EventName>(name: K, payload: Events[K]): void {
  listeners.forEach((l) => l(name, payload))
}

async function call(method: ApiMethod, args: unknown[]): Promise<unknown> {
  if (window.skribly) return window.skribly.invoke(method, ...args)
  mockModule ??= import('./mock')
  const mock = (await mockModule).mockApi as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
  return mock[method](...args)
}

export const api = new Proxy({} as Api, {
  get:
    (_t, method: string) =>
    async (...args: unknown[]) => {
      try {
        return await call(method as ApiMethod, args)
      } catch (error) {
        const message = (error as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
        throw new Error(message, { cause: error })
      }
    }
})

export function on<K extends EventName>(name: K, handler: (payload: Events[K]) => void): () => void {
  const listener: Listener = (n, p) => n === name && handler(p as Events[K])
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const platform = window.skribly?.platform || (navigator.userAgent.includes('Mac') ? 'darwin' : 'linux')
export const isMac = platform === 'darwin'
export const mod = isMac ? '⌘' : 'Ctrl'
