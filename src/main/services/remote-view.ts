/*
 * The remote view: an opt-in HTTP server on the local network that shows the chat threads and terminal panes of this
 * computer in a phone or a browser, and sends a message to a chat thread. It is part of remote control while the app is
 * open, together with answering an approval of a terminal pane.
 *
 * Guest share: the share button of a chat starts a guest link `/guest/<token>` with its own token for that one chat.
 * The guest page shows only that thread and a form that proposes a message. A proposal is kept in memory and sent to the
 * app window as the event guest:proposals; the person there sends it through the chat or dismisses it. At most 20
 * proposals wait for one share, and one address can post at most 30 forms a minute. A share runs the server on its own
 * when the remote view is off, but never turns the remote view on: the owner's token exists only while the person has
 * turned the view on in Settings, so a guest-only server answers nothing but the guest links. Shares end when the share
 * is stopped, the remote view is turned off (that stops the server and every share) or the app quits.
 *
 * The server is off at every start and is not remembered: the person turns it on in Settings and it stops when the app
 * quits. It listens only on the private IPv4 addresses of this computer (10/8, 172.16/12, 192.168/16, or loopback when
 * there is none), never on every interface, and answers only requests that come from a private or loopback address.
 * More than 30 wrong links from one address in a minute get 429 until the minute ends. The pages travel as plain HTTP,
 * so the view is meant for a network the person trusts. Every link carries a random 32-byte token in its path,
 * compared in constant time. The Host header must name an address of this computer (an IP literal or its host name), so
 * a web page that points its own domain at this computer (DNS rebinding) gets nothing. GET and HEAD are refused when
 * they carry an Origin header.
 *
 * The only writes are two form POSTs: sending a message to a chat and answering an approval of a terminal pane. They
 * work only while the person has also turned on control from the phone in Settings: that second switch is off every
 * time the view starts, and without it the pages show no form and a POST gets 403. A POST is accepted only from a page
 * of this server (Sec-Fetch-Site same-origin when sent, and an Origin header equal to the Host), at most 30 a minute from
 * one address, and the pages use the referrer policy same-origin so that their own form sends its Origin and the link
 * with the token never leaves for another site. An answer carries the fingerprint of the prompt and goes through
 * answerApproval, which reads the screen again and types the keys only while the same prompt is still there; "always"
 * is never offered. A sent message is not run by the server itself: it is handed to the app window as the event
 * remote:send, and the window sends it through the same chat path as the composer (goal, queue rules, attachments) and
 * answers with remoteSendDone. Without an open window the message is refused. The data comes from the saved chats (the
 * interface saves them within a second of a change) and the terminal screens kept by the pane service.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { BrowserWindow } from 'electron'
import http from 'node:http'
import os from 'node:os'
import {
  MAX_SEND,
  createLimiter,
  isRemoteId,
  lanAddresses,
  pageLanguage,
  parseRemoteChats,
  peerAllowed,
  renderChat,
  renderList,
  renderGuestChat,
  renderPane,
  type GuestNotice,
  type GuestProposal,
  type GuestShare,
  type GuestShareInfo,
  type PageLang,
  type RemoteChat,
  type RemoteInfo,
  type RemotePane
} from '@shared/remote-view'
import { emit } from '../bus'
import { notificationOptions, type ApprovalResult } from '@shared/approval'
import { readJson } from '../store'
import { answerApproval, approvalOf } from './approvals'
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
        const approval = approvalOf(t.id)
        const options = approval
          ? notificationOptions(approval)
              .filter((o) => o.kind === 'yes' || o.kind === 'no')
              .map((o) => ({ label: o.label, kind: o.kind as 'yes' | 'no' }))
          : []
        const pane: RemotePane = {
          id: t.id,
          title: t.name || t.title || t.id,
          kind: t.agent || t.kind,
          status: t.status,
          screen
        }
        if (approval && options.length)
          pane.approval = {
            question: approval.question,
            ...(approval.command ? { command: approval.command } : {}),
            fingerprint: approval.fingerprint,
            options
          }
        return pane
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
let writes = createLimiter(30, 60_000)
let control = false
let remoteOn = false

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
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff',
  'content-security-policy':
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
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
      ? {
          status: 200,
          type: html,
          body: renderChat(lang, base, chat, parsed.searchParams.get('sent') === '1' ? 'sent' : undefined, control)
        }
      : { status: 404, type: text, body: 'not found' }
  }
  if (rest.length === 2 && rest[0] === 'pane' && isRemoteId(rest[1])) {
    const pane = sources.panes().find((p) => p.id === rest[1])
    return pane
      ? {
          status: 200,
          type: html,
          body: renderPane(
            lang,
            base,
            pane,
            parsed.searchParams.get('answered') === '1' ? 'answered' : undefined,
            control
          )
        }
      : { status: 404, type: text, body: 'not found' }
  }
  return { status: 404, type: text, body: 'not found' }
}

export type RemoteSendResult = 'sent' | 'busy' | 'no-window' | 'failed'

export type RemoteSender = (chatId: string, text: string) => Promise<RemoteSendResult>

let sender: RemoteSender | undefined

export function setRemoteSender(next: RemoteSender | undefined): void {
  sender = next
}

const SEND_TIMEOUT = 10_000
const pending = new Map<string, (ok: boolean) => void>()

export function remoteSendDone(requestId: string, ok: boolean): void {
  const done = pending.get(requestId)
  if (!done) return
  pending.delete(requestId)
  done(ok)
}

export async function sendThroughWindow(chatId: string, text: string): Promise<RemoteSendResult> {
  if (!BrowserWindow.getAllWindows().some((w) => !w.isDestroyed())) return 'no-window'
  const requestId = randomBytes(12).toString('hex')
  const ok = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(requestId)
      resolve(false)
    }, SEND_TIMEOUT)
    pending.set(requestId, (value) => {
      clearTimeout(timer)
      resolve(value)
    })
    emit('remote:send', { requestId, chatId, text })
  })
  return ok ? 'sent' : 'failed'
}

setRemoteSender(sendThroughWindow)

const MAX_BODY = 64_000

function readBody(req: http.IncomingMessage): Promise<string | undefined> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY) {
        resolve(undefined)
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', () => resolve(undefined))
  })
}

export function sameOriginPost(headers: http.IncomingHttpHeaders): boolean {
  const site = headers['sec-fetch-site']
  if (typeof site === 'string' && site !== 'same-origin') return false
  const origin = headers.origin
  if (typeof origin !== 'string' || !origin) return false
  try {
    return new URL(origin).host.toLowerCase() === String(headers.host || '').toLowerCase()
  } catch {
    return false
  }
}

async function handleSend(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  lang: PageLang,
  base: string,
  chatId: string
): Promise<void> {
  const html = 'text/html; charset=utf-8'
  const chat = sources.chats().find((c) => c.id === chatId)
  if (!chat) return reply(res, 404, 'text/plain; charset=utf-8', 'not found', false)
  const type = String(req.headers['content-type'] || '')
  if (!type.toLowerCase().startsWith('application/x-www-form-urlencoded'))
    return reply(res, 415, 'text/plain; charset=utf-8', 'unsupported media type', false)
  const body = await readBody(req)
  if (body === undefined) return reply(res, 413, 'text/plain; charset=utf-8', 'too large', false)
  const text = (new URLSearchParams(body).get('text') || '').trim().slice(0, MAX_SEND)
  let result: RemoteSendResult = 'failed'
  if (text && sender) {
    if (chat.busy) result = 'busy'
    else result = await sender(chat.id, text).catch((): RemoteSendResult => 'failed')
  } else if (!text) result = 'failed'
  if (result === 'sent') {
    res.writeHead(303, { location: `${base}/chat/${encodeURIComponent(chat.id)}?sent=1`, ...SECURITY_HEADERS })
    res.end()
    return
  }
  const fresh = sources.chats().find((c) => c.id === chatId) || chat
  reply(res, result === 'busy' ? 409 : 503, html, renderChat(lang, base, fresh, result, control), false)
}

function failed(res: http.ServerResponse): void {
  if (res.headersSent) res.destroy()
  else reply(res, 500, 'text/plain; charset=utf-8', 'server error', false)
}

export type RemoteAnswerer = (paneId: string, fingerprint: string, kind: 'yes' | 'no') => Promise<ApprovalResult>

let answerer: RemoteAnswerer = answerApproval

export function setRemoteAnswerer(next: RemoteAnswerer | undefined): void {
  answerer = next || answerApproval
}

async function handleAnswer(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  lang: PageLang,
  base: string,
  paneId: string
): Promise<void> {
  const html = 'text/html; charset=utf-8'
  const pane = sources.panes().find((p) => p.id === paneId)
  if (!pane) return reply(res, 404, 'text/plain; charset=utf-8', 'not found', false)
  const type = String(req.headers['content-type'] || '')
  if (!type.toLowerCase().startsWith('application/x-www-form-urlencoded'))
    return reply(res, 415, 'text/plain; charset=utf-8', 'unsupported media type', false)
  const body = await readBody(req)
  if (body === undefined) return reply(res, 413, 'text/plain; charset=utf-8', 'too large', false)
  const form = new URLSearchParams(body)
  const kind = form.get('kind')
  const fingerprint = form.get('fingerprint') || ''
  if ((kind !== 'yes' && kind !== 'no') || !fingerprint)
    return reply(res, 400, 'text/plain; charset=utf-8', 'bad request', false)
  const result = await answerer(paneId, fingerprint, kind).catch(() => ({
    ok: false as const,
    reason: 'unavailable' as const
  }))
  if (result.ok) {
    res.writeHead(303, { location: `${base}/pane/${encodeURIComponent(paneId)}?answered=1`, ...SECURITY_HEADERS })
    res.end()
    return
  }
  const fresh = sources.panes().find((p) => p.id === paneId) || pane
  const gone = result.reason === 'already-answered'
  reply(res, gone ? 409 : 503, html, renderPane(lang, base, fresh, gone ? 'gone' : 'failed', control), false)
}

const MAX_PROPOSALS = 20
const shares = new Map<string, { id: string; chatId: string; token: string }>()
let proposals: GuestProposal[] = []

const shareUrls = (guestToken: string): string[] => {
  if (!servers.length || !port) return []
  return boundHosts.map((h) => `http://${h}:${port}/guest/${guestToken}`)
}

const shareView = (s: { id: string; chatId: string; token: string }): GuestShare => ({
  id: s.id,
  chatId: s.chatId,
  urls: shareUrls(s.token)
})

export function guestShareInfo(): GuestShareInfo {
  return { shares: [...shares.values()].map(shareView), proposals: proposals.map((p) => ({ ...p })) }
}

function notifyGuests(): void {
  emit('guest:proposals', guestShareInfo())
}

export async function guestShareStart(chatId: string): Promise<GuestShareInfo> {
  if (!isRemoteId(chatId)) throw new Error(mt('Nie ma takiego wątku.'))
  await ensureServer()
  const existing = [...shares.values()].find((s) => s.chatId === chatId)
  if (!existing) {
    const id = randomBytes(6).toString('hex')
    shares.set(id, { id, chatId, token: randomBytes(32).toString('hex') })
  }
  notifyGuests()
  return guestShareInfo()
}

export function guestShareStop(shareId: string): GuestShareInfo {
  if (shares.delete(shareId)) {
    proposals = proposals.filter((p) => p.shareId !== shareId)
    if (!shares.size && !remoteOn) closeServers()
    notifyGuests()
  }
  return guestShareInfo()
}

export function guestProposalResolve(proposalId: string): GuestShareInfo {
  const before = proposals.length
  proposals = proposals.filter((p) => p.id !== proposalId)
  if (proposals.length !== before) notifyGuests()
  return guestShareInfo()
}

const guestShareOf = (guestToken: string) => {
  for (const s of shares.values()) {
    const a = Buffer.from(guestToken)
    const b = Buffer.from(s.token)
    if (a.length === b.length && timingSafeEqual(a, b)) return s
  }
  return undefined
}

function guestPage(lang: PageLang, share: { chatId: string; token: string }, notice?: GuestNotice): string {
  const chat = sources.chats().find((c) => c.id === share.chatId)
  if (!chat) return ''
  return renderGuestChat(lang, `/guest/${encodeURIComponent(share.token)}`, chat, notice)
}

async function handlePropose(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  lang: PageLang,
  share: { id: string; chatId: string; token: string }
): Promise<void> {
  const html = 'text/html; charset=utf-8'
  const base = `/guest/${encodeURIComponent(share.token)}`
  const type = String(req.headers['content-type'] || '')
  if (!type.toLowerCase().startsWith('application/x-www-form-urlencoded'))
    return reply(res, 415, 'text/plain; charset=utf-8', 'unsupported media type', false)
  const body = await readBody(req)
  if (body === undefined) return reply(res, 413, 'text/plain; charset=utf-8', 'too large', false)
  const text = (new URLSearchParams(body).get('text') || '').trim().slice(0, MAX_SEND)
  if (!text) {
    const page = guestPage(lang, share, 'failed')
    return reply(res, page ? 400 : 404, page ? html : 'text/plain; charset=utf-8', page || 'not found', false)
  }
  if (proposals.filter((p) => p.shareId === share.id).length >= MAX_PROPOSALS) {
    const page = guestPage(lang, share, 'full')
    return reply(res, page ? 429 : 404, page ? html : 'text/plain; charset=utf-8', page || 'not found', false)
  }
  proposals.push({ id: randomBytes(6).toString('hex'), shareId: share.id, chatId: share.chatId, text, at: Date.now() })
  notifyGuests()
  res.writeHead(303, { location: `${base}/?proposed=1`, ...SECURITY_HEADERS })
  res.end()
}

function handle(req: http.IncomingMessage, res: http.ServerResponse): void {
  const head = req.method === 'HEAD'
  const method = req.method || 'GET'
  const peer = req.socket.remoteAddress || ''
  const post = method === 'POST'
  const originOk = post ? sameOriginPost(req.headers) : !req.headers.origin
  if (!peerAllowed(peer) || !originOk || !hostAllowed(req.headers.host, boundHosts, os.hostname())) {
    return reply(res, 403, 'text/plain; charset=utf-8', 'forbidden', head)
  }
  if (failures.over(peer)) return reply(res, 429, 'text/plain; charset=utf-8', 'too many requests', head)
  if (post) {
    try {
      const parsed = new URL(req.url || '/', 'http://remote.invalid')
      const parts = parsed.pathname
        .split('/')
        .filter(Boolean)
        .map((p) => decodeURIComponent(p))
      const lang = pageLanguage(req.headers['accept-language'], sources.uiLanguage())
      const route =
        parts.length === 4 && sameToken(parts[0]) && isRemoteId(parts[2])
          ? parts[1] === 'chat' && parts[3] === 'send'
            ? handleSend
            : parts[1] === 'pane' && parts[3] === 'answer'
              ? handleAnswer
              : undefined
          : undefined
      if (route) {
        if (!control) return reply(res, 403, 'text/plain; charset=utf-8', 'control from the phone is off', false)
        if (writes.over(peer)) return reply(res, 429, 'text/plain; charset=utf-8', 'too many requests', false)
        writes.count(peer)
        void route(req, res, lang, `/${encodeURIComponent(parts[0])}`, parts[2]).catch(() => failed(res))
        return
      }
      if (parts.length === 3 && parts[0] === 'guest' && parts[2] === 'propose') {
        const share = guestShareOf(parts[1])
        if (share) {
          if (writes.over(peer)) return reply(res, 429, 'text/plain; charset=utf-8', 'too many requests', false)
          writes.count(peer)
          void handlePropose(req, res, lang, share).catch(() => failed(res))
          return
        }
      }
    } catch {}
    failures.count(peer)
    return reply(res, 404, 'text/plain; charset=utf-8', 'not found', false)
  }
  try {
    const parsed = new URL(req.url || '/', 'http://remote.invalid')
    const parts = parsed.pathname
      .split('/')
      .filter(Boolean)
      .map((p) => decodeURIComponent(p))
    if (parts.length === 2 && parts[0] === 'guest' && (method === 'GET' || method === 'HEAD')) {
      const share = guestShareOf(parts[1])
      const lang = pageLanguage(req.headers['accept-language'], sources.uiLanguage())
      const page = share
        ? guestPage(lang, share, parsed.searchParams.get('proposed') === '1' ? 'proposed' : undefined)
        : ''
      if (!page) failures.count(peer)
      return reply(
        res,
        page ? 200 : 404,
        page ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8',
        page || 'not found',
        head
      )
    }
  } catch {}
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

async function ensureServer(): Promise<void> {
  if (servers.length) return
  const first = await listenFirst(bindHosts().filter((h) => h === '127.0.0.1' || peerAllowed(h)))
  if (!first) throw new Error(mt('Nie udało się uruchomić podglądu zdalnego na adresie sieci lokalnej.'))
  const at = (first.srv.address() as { port: number }).port
  const others = await Promise.all(first.rest.map(async (host) => ({ host, srv: await listen(host, at) })))
  const started = [{ host: first.host, srv: first.srv }, ...others].filter(
    (s): s is { host: string; srv: http.Server } => Boolean(s.srv)
  )
  failures = createLimiter(30, 60_000)
  writes = createLimiter(30, 60_000)
  servers = started.map((s) => s.srv)
  boundHosts = started.map((s) => s.host)
  port = at
}

function closeServers(): void {
  for (const srv of servers) {
    srv.close()
    srv.closeAllConnections?.()
  }
  servers = []
  boundHosts = []
  port = undefined
}

export async function startRemoteView(): Promise<RemoteInfo> {
  await ensureServer()
  if (!remoteOn) {
    remoteOn = true
    token = randomBytes(32).toString('hex')
    control = false
  }
  return remoteViewInfo()
}

export function stopRemoteView(): void {
  remoteOn = false
  token = ''
  control = false
  closeServers()
  if (shares.size || proposals.length) {
    shares.clear()
    proposals = []
    notifyGuests()
  }
}

export function setRemoteControl(on: boolean): RemoteInfo {
  control = Boolean(on) && remoteOn
  return remoteViewInfo()
}

export function remoteViewInfo(): RemoteInfo {
  if (!remoteOn || !servers.length || !port) return { running: false, control: false, urls: [] }
  return { running: true, control, port, urls: boundHosts.map((h) => `http://${h}:${port}/${token}`) }
}
