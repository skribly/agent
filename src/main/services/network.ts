/*
 * The one place where the switch "no network calls by the app" is applied.
 *
 * Every request the app starts itself goes through netFetch(), or is preceded by guard() or networkBlocked() with the
 * id of its entry in src/shared/privacy.ts. When the switch is on, the call ends with a calm "switched off" result
 * (NetworkOffError, or false from networkBlocked) before anything is sent. Loopback addresses stay open: they never
 * leave the machine. The agents in the panes are separate programs and are not reached by this switch.
 * This file imports nothing from Electron, so tests can load it; services/settings.ts registers the reader of the
 * setting. test/network-calls.test.ts fails when a network call exists that this file does not stand in front of.
 */
import type { NetworkId } from '@shared/privacy'
import { recordLedgerEvent } from './ledger'

export const NETWORK_OFF_MESSAGE =
  'Połączenia sieciowe aplikacji są wyłączone (Ustawienia → Prywatność i sieć). Nic nie zostało wysłane.'

export class NetworkOffError extends Error {
  readonly networkOff = true
  constructor() {
    super(NETWORK_OFF_MESSAGE)
    this.name = 'NetworkOffError'
  }
}

export const isNetworkOff = (error: unknown): error is NetworkOffError => error instanceof NetworkOffError

let reader: () => boolean = () => false

export function registerNetworkSwitch(read: () => boolean): void {
  reader = read
}

export const isNetworkSwitchOn = (): boolean => reader()

export const isLoopback = (target?: string | URL): boolean => {
  if (!target) return false
  try {
    const host = new URL(target).hostname.replace(/^\[|\]$/g, '')
    return host === 'localhost' || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host)
  } catch {
    return false
  }
}

export function networkBlocked(id: NetworkId, target?: string | URL): boolean {
  void id
  return reader() && !isLoopback(target)
}

export function guard(id: NetworkId, target?: string | URL): void {
  if (networkBlocked(id, target)) throw new NetworkOffError()
}

const MAX_HOPS = 5

function hostOf(target?: string | URL): string {
  if (!target) return 'unknown'
  try {
    return new URL(target).hostname.toLowerCase()
  } catch {
    return 'invalid'
  }
}

function bodyBytesOf(body: RequestInit['body']): number {
  if (!body) return 0
  if (typeof body === 'string') return Buffer.byteLength(body, 'utf8')
  if (body instanceof Uint8Array) return body.byteLength
  if (body instanceof ArrayBuffer) return body.byteLength
  return 0
}

export async function netFetch(
  id: NetworkId,
  input: string | URL,
  init?: RequestInit,
  transport: (input: string | URL, init?: RequestInit) => Promise<Response> = (i, o) => fetch(i, o)
): Promise<Response> {
  const host = hostOf(input)
  const method = (init?.method ?? 'GET').toUpperCase()
  const bytesOut = bodyBytesOf(init?.body)

  if (networkBlocked(id, input)) {
    recordLedgerEvent({ id, host, method, blocked: true, status: null, bytesOut: 0, bytesIn: 0 })
    throw new NetworkOffError()
  }

  const recordResponse = (res: Response): Response => {
    const rawLen = Number(res.headers?.get?.('content-length') ?? 0)
    const bytesIn = Number.isFinite(rawLen) && rawLen > 0 ? rawLen : 0
    recordLedgerEvent({ id, host, method, blocked: false, status: res.status, bytesOut, bytesIn })
    return res
  }

  if (!reader()) return recordResponse(await transport(input, init))
  const follow = async (url: URL, hop: number): Promise<Response> => {
    if (hop > MAX_HOPS) {
      recordLedgerEvent({ id, host: hostOf(url), method, blocked: true, status: null, bytesOut: 0, bytesIn: 0 })
      throw new NetworkOffError()
    }
    const response = await transport(url, { ...init, redirect: 'manual' })
    if (response.status < 300 || response.status >= 400) return recordResponse(response)
    const location = response.headers.get('location')
    if (!location) return recordResponse(response)
    const next = new URL(location, url)
    if (!isLoopback(next)) {
      recordLedgerEvent({ id, host: hostOf(next), method, blocked: true, status: null, bytesOut: 0, bytesIn: 0 })
      throw new NetworkOffError()
    }
    return follow(next, hop + 1)
  }
  return follow(new URL(input), 0)
}
