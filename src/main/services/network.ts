/*
 * The one place where the switch "no network calls by the app" is applied.
 *
 * Every request the app starts itself goes through netFetch(), or is preceded by guard() or networkBlocked() with the
 * id of its entry in src/shared/privacy.ts. When the switch is on, the call ends with a calm "switched off" result
 * (NetworkOffError, or false from networkBlocked) before anything is sent. Loopback addresses stay open: they never
 * leave the machine. The agents in the panes are separate programs and are not reached by this switch.
 * This file imports nothing from Electron, so tests can load it; services/settings.ts registers the reader of the
 * setting and the 90-day JSONL ledger path. networkBlocked() is a plain check with no side effect; a call is written
 * to the ledger (services/ledger.ts: host, bytes out/in, timestamp, optional task or pane id) only where it is made
 * or refused: once by netFetch() with its byte counts, by guard() before a call that does not go through netFetch(),
 * and by the window's page requests (window-security.ts). Loopback calls are not noted.
 */
import type { NetworkId, NetworkLedgerEntry } from '@shared/privacy'
import { appendLedgerEntry, readLedgerEntries } from './ledger'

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

export interface NetworkCallMeta {
  bytesOut?: number
  bytesIn?: number
  taskId?: string
  paneId?: string
}

const hostOf = (target?: string | URL): string => {
  if (!target) return ''
  try {
    return new URL(target).host
  } catch {
    return ''
  }
}

const bodyByteLength = (body: RequestInit['body']): number => {
  if (!body) return 0
  if (typeof body === 'string') return Buffer.byteLength(body, 'utf8')
  if (body instanceof Uint8Array) return body.byteLength
  if (body instanceof ArrayBuffer) return body.byteLength
  if (ArrayBuffer.isView(body)) return body.byteLength
  if (body instanceof URLSearchParams) return Buffer.byteLength(body.toString(), 'utf8')
  return 0
}

const responseByteLength = (response: Response): number => {
  const header = response.headers.get('content-length')
  if (!header) return 0
  const parsed = Number.parseInt(header, 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
}

export function noteCall(
  id: NetworkId,
  target: string | URL | undefined,
  blocked: boolean,
  now = Date.now(),
  meta?: NetworkCallMeta
): void {
  if (isLoopback(target)) return
  const host = hostOf(target)
  appendLedgerEntry(
    {
      id,
      host,
      blocked,
      first: now,
      last: now,
      bytesOut: meta?.bytesOut ?? 0,
      bytesIn: meta?.bytesIn ?? 0,
      ...(meta?.taskId ? { taskId: meta.taskId } : {}),
      ...(meta?.paneId ? { paneId: meta.paneId } : {})
    },
    now
  )
}

export const networkLedger = (): NetworkLedgerEntry[] => readLedgerEntries()

export function networkBlocked(id: NetworkId, target?: string | URL): boolean {
  void id
  return reader() && !isLoopback(target)
}

export function guard(id: NetworkId, target?: string | URL, meta?: NetworkCallMeta): void {
  const blocked = networkBlocked(id, target)
  noteCall(id, target, blocked, Date.now(), meta)
  if (blocked) throw new NetworkOffError()
}

const MAX_HOPS = 5
const FIRST_RESPONSE_MS = 60_000

type Transport = (input: string | URL, init?: RequestInit) => Promise<Response>

async function untilResponse(transport: Transport, input: string | URL, init?: RequestInit): Promise<Response> {
  const own = new AbortController()
  const timer = setTimeout(
    () => own.abort(new DOMException('The server did not answer in time.', 'TimeoutError')),
    FIRST_RESPONSE_MS
  )
  const signal = init?.signal ? AbortSignal.any([init.signal, own.signal]) : own.signal
  try {
    return await transport(input, { ...init, signal })
  } finally {
    clearTimeout(timer)
  }
}

export async function netFetch(
  id: NetworkId,
  input: string | URL,
  init?: RequestInit,
  transport: Transport = (i, o) => fetch(i, o),
  meta?: NetworkCallMeta
): Promise<Response> {
  const bytesOut = meta?.bytesOut ?? bodyByteLength(init?.body)
  if (reader() && !isLoopback(input)) {
    noteCall(id, input, true, Date.now(), { ...meta, bytesOut, bytesIn: 0 })
    throw new NetworkOffError()
  }
  const run = async (): Promise<Response> => {
    if (!reader()) return untilResponse(transport, input, init)
    const follow = async (url: URL, hop: number): Promise<Response> => {
      if (hop > MAX_HOPS) throw new NetworkOffError()
      const response = await untilResponse(transport, url, { ...init, redirect: 'manual' })
      if (response.status < 300 || response.status >= 400) return response
      const location = response.headers.get('location')
      if (!location) return response
      const next = new URL(location, url)
      if (!isLoopback(next)) throw new NetworkOffError()
      return follow(next, hop + 1)
    }
    return follow(new URL(input), 0)
  }
  const response = await run()
  const bytesIn = meta?.bytesIn ?? responseByteLength(response)
  noteCall(id, input, false, Date.now(), { ...meta, bytesOut, bytesIn })
  return response
}
