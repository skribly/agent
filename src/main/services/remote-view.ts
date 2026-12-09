/*
 * The read-only remote view: an opt-in HTTP server on the local network that shows the chat threads and terminal panes
 * of this computer in a phone or a browser. It is the first part of remote control while the app is open; sending a
 * message and answering an approval come in later steps.
 *
 * The server is off at every start and is not remembered: the person turns it on in Settings and it stops when the app
 * quits. It listens only on the private IPv4 addresses of this computer (10/8, 172.16/12, 192.168/16, or loopback when
 * there is none), never on every interface, and answers only requests that come from a private or loopback address.
 * More than 30 wrong links from one address in a minute get 429 until the minute ends. The pages travel as plain HTTP,
 * so the view is meant for a network the person trusts. Every link carries a random 32-byte token in its path,
 * compared in constant time. Only GET and HEAD are
 * answered; nothing can be changed through it. The Host header must name an address of this computer (an IP literal
 * or its host name), so a web page that points its own domain at this computer (DNS rebinding) gets nothing, and a
 * request with an Origin header is refused. The data comes from the saved chats (the interface saves them within a
 * second of a change) and the terminal screens kept by the pane service.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import os from 'node:os'
import {
  createLimiter,
  isRemoteId,
  lanAddresses,
  pageLanguage,
  parseRemoteChats,
  peerAllowed,
  renderChat,
  renderList,
  renderPane,
  type PageLang,
  type RemoteChat,
  type RemoteInfo,
  type RemotePane
} from '@shared/remote-view'
import { readJson } from '../store'
import { chatSteerState } from './chat'
import { listTerminals, readTerminal } from './pty'
import { mt, uiLanguage } from './ui-language'

export interface RemoteSources {
  chats(): RemoteChat[]
  panes(): RemotePane[]
  uiLanguage(): string
}

const SCREEN_LINES = 300

const defaultSources: RemoteSources = {
  chats: () => parseRemoteChats(readJson<unknown>('chats', []), (id) => chatSteerState(id).busy),
  panes: () =>
    listTerminals()
      .filter((t) => !t.hidden)
      .map((t) => {
        let screen = ''
        try {
          screen = readTerminal(t.id, SCREEN_LINES)
        } catch {
          screen = ''
        }
        return { id: t.id, title: t.name || t.title || t.id, kind: t.agent || t.kind, status: t.status, screen }
      }),
  uiLanguage
}

const defaultBindHosts = (): string[] => {
  const addresses = lanAddresses(os.networkInterfaces())
  return addresses.length ? addresses : ['127.0.0.1']
}

let sources: RemoteSources = defaultSources
let bindHosts: () => string[] = defaultBindHosts
let servers: http.Server[] = []
let boundHosts: string[] = []
let token = ''
let port: number | undefined
let failures = createLimiter(30, 60_000)

export function setRemoteSources(next: RemoteSources | undefined): void {
  sources = next || defaultSources
}

export function setRemoteBindHosts(next: (() => string[]) | undefined): void {
  bindHosts = next || defaultBindHosts
}

const sameToken = (given: string): boolean => {
  const a = Buffer.from(given)
  const b = Buffer.from(token)
  return Boolean(token) && a.length === b.length && timingSafeEqual(a, b)
}

const bareHost = (host: string): string => {
  const h = host.trim().toLowerCase()
  if (h.startsWith('[')) return h.slice(1, h.indexOf(']'))
  const colon = h.lastIndexOf(':')
  return colon > -1 && h.indexOf(':') === colon ? h.slice(0, colon) : h
}

export function hostAllowed(host: string | undefined, addresses: string[], hostname: string): boolean {
  if (!host) return false
  const h = bareHost(host)
  if (!h) return false
  if (h === 'localhost' || h === '::1') return true
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return h.startsWith('127.') || addresses.includes(h)
  const name = hostname.toLowerCase()
  return Boolean(name) && (h === name || h === `${name}.local`)
}

const SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'content-security-policy':
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-frame-options': 'DENY'
}

function reply(res: http.ServerResponse, status: number, type: string, body: string, head: boolean): void {
  res.writeHead(status, { 'content-type': type, ...SECURITY_HEADERS })
  res.end(head ? undefined : body)
}

export function routeRemote(
  method: string,
  url: string,
  lang: PageLang
): { status: number; type: string; body: string } {
  const html = 'text/html; charset=utf-8'
  const text = 'text/plain; charset=utf-8'
  if (method !== 'GET' && method !== 'HEAD') return { status: 405, type: text, body: 'method not allowed' }
  const parsed = new URL(url, 'http://remote.invalid')
  const parts = parsed.pathname
    .split('/')
    .filter(Boolean)
    .map((p) => decodeURIComponent(p))
  if (!parts.length || !sameToken(parts[0])) return { status: 404, type: text, body: 'not found' }
  const base = `/${encodeURIComponent(parts[0])}`
  const rest = parts.slice(1)
  if (rest.length === 0)
    return { status: 200, type: html, body: renderList(lang, base, sources.chats(), sources.panes()) }
  if (rest.length === 1 && rest[0] === 'state.json') {
    const chats = sources.chats().map((c) => ({ id: c.id, title: c.title, agent: c.agent, busy: c.busy }))
    const panes = sources.panes().map((p) => ({ id: p.id, title: p.title, kind: p.kind, status: p.status }))
    return {
      status: 200,
      type: 'application/json; charset=utf-8',
      body: JSON.stringify({ chats, panes })
    }
  }
  if (rest.length === 2 && rest[0] === 'chat' && isRemoteId(rest[1])) {
    const chat = sources.chats().find((c) => c.id === rest[1])
    return chat
      ? { status: 200, type: html, body: renderChat(lang, base, chat) }
      : { status: 404, type: text, body: 'not found' }
  }
  if (rest.length === 2 && rest[0] === 'pane' && isRemoteId(rest[1])) {
    const pane = sources.panes().find((p) => p.id === rest[1])
    return pane
      ? { status: 200, type: html, body: renderPane(lang, base, pane) }
      : { status: 404, type: text, body: 'not found' }
  }
  return { status: 404, type: text, body: 'not found' }
}

function handle(req: http.IncomingMessage, res: http.ServerResponse): void {
  const head = req.method === 'HEAD'
  const peer = req.socket.remoteAddress || ''
  if (!peerAllowed(peer) || req.headers.origin || !hostAllowed(req.headers.host, boundHosts, os.hostname())) {
    return reply(res, 403, 'text/plain; charset=utf-8', 'forbidden', head)
  }
  if (failures.over(peer)) return reply(res, 429, 'text/plain; charset=utf-8', 'too many requests', head)
  let out: { status: number; type: string; body: string }
  try {
    const lang = pageLanguage(req.headers['accept-language'], sources.uiLanguage())
    out = routeRemote(req.method || 'GET', req.url || '/', lang)
  } catch {
    out = { status: 400, type: 'text/plain; charset=utf-8', body: 'bad request' }
  }
  if (out.status === 404) failures.count(peer)
  reply(res, out.status, out.type, out.body, head)
}

function listen(host: string, at: number): Promise<http.Server | undefined> {
  const srv = http.createServer(handle)
  srv.headersTimeout = 30_000
  srv.requestTimeout = 60_000
  return new Promise((resolve) => {
    srv.once('error', () => resolve(undefined))
    srv.listen(at, host, () => resolve(srv))
  })
}

async function listenFirst(hosts: string[]): Promise<{ srv: http.Server; host: string; rest: string[] } | undefined> {
  if (!hosts.length) return undefined
  const srv = await listen(hosts[0], 0)
  return srv ? { srv, host: hosts[0], rest: hosts.slice(1) } : listenFirst(hosts.slice(1))
}

export async function startRemoteView(): Promise<RemoteInfo> {
  if (!servers.length) {
    const first = await listenFirst(bindHosts().filter((h) => h === '127.0.0.1' || peerAllowed(h)))
    if (!first) throw new Error(mt('Nie udało się uruchomić podglądu zdalnego na adresie sieci lokalnej.'))
    const at = (first.srv.address() as { port: number }).port
    const others = await Promise.all(first.rest.map(async (host) => ({ host, srv: await listen(host, at) })))
    const started = [{ host: first.host, srv: first.srv }, ...others].filter(
      (s): s is { host: string; srv: http.Server } => Boolean(s.srv)
    )
    token = randomBytes(32).toString('hex')
    failures = createLimiter(30, 60_000)
    servers = started.map((s) => s.srv)
    boundHosts = started.map((s) => s.host)
    port = at
  }
  return remoteViewInfo()
}

export function stopRemoteView(): void {
  if (!servers.length) return
  for (const srv of servers) {
    srv.close()
    srv.closeAllConnections?.()
  }
  servers = []
  boundHosts = []
  port = undefined
  token = ''
}

export function remoteViewInfo(): RemoteInfo {
  if (!servers.length || !port) return { running: false, urls: [] }
  return { running: true, port, urls: boundHosts.map((h) => `http://${h}:${port}/${token}`) }
}
