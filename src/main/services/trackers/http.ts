/*
 * This module provides HTTP requests and error formatting for tracker clients.
 * It handles timeouts, JSON responses, request bodies, and readable API errors.
 * A download follows redirects by hand (at most five, http or https only) and sends the caller's headers, which carry
 * the tracker's credentials, only while the address stays on the origin it started from; its size cap holds while the
 * body streams.
 */

import type { NetworkId } from '@shared/privacy'
import { stripTags } from '@shared/linear-text'
import { guard, isNetworkOff, netFetch } from '../network'

export class TrackerError extends Error {}

export async function request<T>(
  url: string,
  init: RequestInit & { timeoutMs?: number; net?: NetworkId } = {}
): Promise<T> {
  const { net = 'trackers', ...options } = init
  guard(net, url)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 20_000)
  let response: Response
  try {
    response = await netFetch(net, url, {
      ...options,
      signal: controller.signal,
      headers: { Accept: 'application/json', ...init.headers }
    })
  } catch (error) {
    if (isNetworkOff(error)) throw error
    const reason = (error as Error).name === 'AbortError' ? 'brak odpowiedzi w 20 s' : (error as Error).message
    throw new TrackerError(`Nie udało się połączyć z ${new URL(url).host}: ${reason}`)
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok)
    throw new TrackerError(httpMessage(response.status, await response.text().catch(() => ''), init.method || 'GET'))
  const text = response.status === 204 ? '' : await response.text()
  if (!text.trim()) return undefined as T
  try {
    return JSON.parse(text) as T
  } catch {
    throw new TrackerError(
      `Tracker zwrócił odpowiedź, która nie jest JSON-em (HTTP ${response.status}). Sprawdź adres — może wskazuje stronę logowania zamiast API.`
    )
  }
}

export async function download(
  url: string,
  init: { headers?: Record<string, string>; maxBytes: number; timeoutMs?: number; net?: NetworkId }
): Promise<Buffer> {
  const { net = 'trackers' } = init
  guard(net, url)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 60_000)
  try {
    const origin = new URL(url).origin
    const follow = async (at: URL, hop: number): Promise<Response> => {
      const headers = { Accept: '*/*', ...(at.origin === origin ? init.headers : {}) }
      let answer: Response
      try {
        answer = await netFetch(net, at, { headers, signal: controller.signal, redirect: 'manual' })
      } catch (error) {
        if (isNetworkOff(error)) throw error
        throw new TrackerError(`Nie udało się połączyć z ${at.host}: ${(error as Error).message}`)
      }
      const location = answer.status >= 300 && answer.status < 400 ? answer.headers.get('location') : null
      if (!location) return answer
      if (hop >= 5) throw new TrackerError('Za dużo przekierowań.')
      const next = new URL(location, at)
      if (next.protocol !== 'https:' && next.protocol !== 'http:') {
        throw new TrackerError('Nieobsługiwany adres załącznika.')
      }
      return follow(next, hop + 1)
    }
    const response = await follow(new URL(url), 0)
    if (!response.ok) throw new TrackerError(httpMessage(response.status, ''))
    const declared = Number(response.headers.get('content-length'))
    if (declared > init.maxBytes) throw new TrackerError('plik jest za duży')
    const chunks: Uint8Array[] = []
    let total = 0
    for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) {
      total += chunk.length
      if (total > init.maxBytes) throw new TrackerError('plik jest za duży')
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  } finally {
    clearTimeout(timer)
  }
}

interface ErrorItem {
  message?: string
  field?: string
  code?: string
}

interface ErrorBody {
  errors?: unknown
  errorMessages?: unknown
  message?: unknown
  error?: unknown
}

const describeEntries = (value: object): string[] =>
  Object.entries(value).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)

export function errorDetail(body: string): string {
  try {
    const j = JSON.parse(body) as ErrorBody
    const parts: string[] = []
    if (Array.isArray(j.errors))
      parts.push(
        ...(j.errors as Array<string | ErrorItem>).map((e) =>
          typeof e === 'string' ? e : e.message || [e.field, e.code].filter(Boolean).join(': ')
        )
      )
    else if (j.errors && typeof j.errors === 'object') parts.push(...describeEntries(j.errors))
    if (Array.isArray(j.errorMessages)) parts.push(...(j.errorMessages as string[]))
    if (typeof j.message === 'string') parts.unshift(j.message)
    else if (j.message && typeof j.message === 'object') parts.push(...describeEntries(j.message))
    if (typeof j.error === 'string') parts.push(j.error)
    return parts.filter(Boolean).join('; ').slice(0, 300)
  } catch {
    return stripTags(body, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)
  }
}

export function httpMessage(status: number, body: string, method = 'GET'): string {
  const detail = errorDetail(body)
  const tail = detail ? ` Odpowiedź trackera: ${detail}` : ''
  const write = method !== 'GET'
  switch (status) {
    case 401:
      return `Tracker odrzucił klucz (HTTP 401). Sprawdź, czy token jest aktualny i wklejony w całości (a w Jira Cloud — czy e-mail pasuje do tokenu).${tail}`
    case 403:
      return write
        ? `Brak uprawnień do tej operacji (HTTP 403). Token albo Twoje konto nie może zmieniać tego zadania — sprawdź zakres tokenu (np. Issues: Read and write, api) i rolę w projekcie.${tail}`
        : `Brak dostępu (HTTP 403). Sprawdź uprawnienia tokenu i dostęp do projektu.${tail}`
    case 404:
      return `Nie znaleziono (HTTP 404). Sprawdź adres trackera, numer zadania i czy masz dostęp do projektu.${tail}`
    case 400:
    case 422:
      return `Tracker nie przyjął danych (HTTP ${status}). Sprawdź wymagane pola, typ, status i uprawnienia w projekcie.${tail}`
    case 409:
      return `Konflikt (HTTP 409) — zadanie zmieniło się w międzyczasie. Odśwież i spróbuj ponownie.${tail}`
    case 429:
      return `Za dużo zapytań (HTTP 429). Odczekaj chwilę i spróbuj ponownie.${tail}`
    default:
      return status >= 500
        ? `Błąd serwera trackera (HTTP ${status}). Spróbuj ponownie za chwilę.${tail}`
        : `HTTP ${status}.${tail}`
  }
}

export const json = (method: string, body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method,
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
})

export const trimUrl = (url: string): string => {
  let end = url.length
  while (end > 0 && url[end - 1] === '/') end -= 1
  return url.slice(0, end)
}

export interface AdfNode {
  type?: string
  text?: string
  content?: AdfNode[]
  attrs?: { text?: string }
}

export function adfToText(node: AdfNode | string | null | undefined): string {
  if (!node) return ''
  if (typeof node === 'string') return node
  if (node.type === 'text') return node.text || ''
  if (node.type === 'hardBreak') return '\n'
  const children = (node.content || []).map(adfToText)
  switch (node.type) {
    case 'paragraph':
    case 'heading':
      return children.join('') + '\n\n'
    case 'listItem':
      return '- ' + children.join('').trim() + '\n'
    case 'bulletList':
    case 'orderedList':
      return children.join('') + '\n'
    case 'codeBlock':
      return '```\n' + children.join('') + '\n```\n\n'
    case 'mention':
      return '@' + (node.attrs?.text || '')
    default:
      return children.join('')
  }
}
