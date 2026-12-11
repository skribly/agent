/*
 * The one place where the switch "no network calls by the app" is applied.
 *
 * Every request the app starts itself goes through netFetch(), or is preceded by guard() or networkBlocked() with the
 * id of its entry in src/shared/privacy.ts. When the switch is on, the call ends with a calm "switched off" result
 * (NetworkOffError, or false from networkBlocked) before anything is sent. Loopback addresses stay open: they never
 * leave the machine. The agents in the panes are separate programs and are not reached by this switch.
 * This file imports nothing from Electron, so tests can load it; services/settings.ts registers the reader of the
 * setting. test/network-calls.test.ts fails when a network call exists that this file does not stand in front of.
 * The same three entry points keep the privacy ledger: every call they let out, and every call the switch stopped, is
 * noted with its entry id, the host only (never a path or query) and the first and last time, in memory only, for the
 * list on the Privacy and network page. Loopback calls are not noted, as they never leave the machine.
 */
import type { NetworkId, NetworkLedgerEntry } from '@shared/privacy'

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

const LEDGER_MAX = 200
const ledger = new Map<string, NetworkLedgerEntry>()

const hostOf = (target?: string | URL): string => {
  if (!target) return ''
  try {
    return new URL(target).host
  } catch {
    return ''
  }
}

export function noteCall(id: NetworkId, target: string | URL | undefined, blocked: boolean, now = Date.now()): void {
  if (isLoopback(target)) return
  const host = hostOf(target)
  const key = `${id}\u0000${host}\u0000${blocked}`
  const seen = ledger.get(key)
  ledger.delete(key)
  ledger.set(key, { id, host, blocked, first: seen?.first ?? now, last: now })
  if (ledger.size > LEDGER_MAX) ledger.delete(ledger.keys().next().value as string)
}

export const networkLedger = (): NetworkLedgerEntry[] => [...ledger.values()].toReversed()

export function networkBlocked(id: NetworkId, target?: string | URL): boolean {
  const blocked = reader() && !isLoopback(target)
  noteCall(id, target, blocked)
  return blocked
}

export function guard(id: NetworkId, target?: string | URL): void {
  if (networkBlocked(id, target)) throw new NetworkOffError()
}

const MAX_HOPS = 5

export async function netFetch(
  id: NetworkId,
  input: string | URL,
  init?: RequestInit,
  transport: (input: string | URL, init?: RequestInit) => Promise<Response> = (i, o) => fetch(i, o)
): Promise<Response> {
  guard(id, input)
  if (!reader()) return transport(input, init)
  const follow = async (url: URL, hop: number): Promise<Response> => {
    if (hop > MAX_HOPS) throw new NetworkOffError()
    const response = await transport(url, { ...init, redirect: 'manual' })
    if (response.status < 300 || response.status >= 400) return response
    const location = response.headers.get('location')
    if (!location) return response
    const next = new URL(location, url)
    if (!isLoopback(next)) throw new NetworkOffError()
    return follow(next, hop + 1)
  }
  return follow(new URL(input), 0)
}
