/*
 * The remote view: an opt-in HTTP server on the local network that shows the chat threads and terminal panes of this
 * computer in a phone or a browser, and sends a message to a chat thread. It is part of remote control while the app is
 * open, together with answering an approval of a terminal pane.
 *
 * The server is off at every start and is not remembered: the person turns it on in Settings and it stops when the app
 * quits. Every link carries a random 32-byte token in its path, compared in constant time. The Host header must name an
 * address of this computer (an IP literal or its host name), so a web page that points its own domain at this computer
 * (DNS rebinding) gets nothing. GET and HEAD are refused when they carry an Origin header. The only writes are two form
 * POSTs: sending a message to a chat and answering an approval of a terminal pane. Both are accepted only from a page of
 * this server (Sec-Fetch-Site same-origin when sent, and an Origin header equal to the Host), and the pages use the
 * referrer policy same-origin so that their own form sends its Origin and the link with the token never leaves for
 * another site. An answer carries the fingerprint of the prompt and goes through answerApproval, which reads the screen
 * again and types the keys only while the same prompt is still there; "always" is never offered. A sent message is not run by the
 * server itself: it is handed to the app window as the event remote:send, and the window sends it through the same chat
 * path as the composer (goal, queue rules, attachments) and answers with remoteSendDone. Without an open window the
 * message is refused. The data comes from the saved chats (the interface saves them within a second of a change) and
 * the terminal screens kept by the pane service.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { BrowserWindow } from 'electron'
import http from 'node:http'
import os from 'node:os'
import {
  MAX_SEND,
  isRemoteId,
  lanAddresses,
  pageLanguage,
  parseRemoteChats,
  renderChat,
  renderList,
  renderPane,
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
import { uiLanguage } from './ui-language'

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

let sources: RemoteSources = defaultSources
let server: http.Server | undefined
let token = ''
let port: number | undefined

export function setRemoteSources(next: RemoteSources | undefined): void {
  sources = next || defaultSources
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
          body: renderChat(lang, base, chat, parsed.searchParams.get('sent') === '1' ? 'sent' : undefined)
        }
      : { status: 404, type: text, body: 'not found' }
  }
  if (rest.length === 2 && rest[0] === 'pane' && isRemoteId(rest[1])) {
    const pane = sources.panes().find((p) => p.id === rest[1])
    return pane
      ? {
          status: 200,
          type: html,
          body: renderPane(lang, base, pane, parsed.searchParams.get('answered') === '1' ? 'answered' : undefined)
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
  reply(res, result === 'busy' ? 409 : 503, html, renderChat(lang, base, fresh, result), false)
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
  reply(res, gone ? 409 : 503, html, renderPane(lang, base, fresh, gone ? 'gone' : 'failed'), false)
}

function handle(req: http.IncomingMessage, res: http.ServerResponse): void {
  const head = req.method === 'HEAD'
  const method = req.method || 'GET'
  const addresses = lanAddresses(os.networkInterfaces())
  const post = method === 'POST'
  const originOk = post ? sameOriginPost(req.headers) : !req.headers.origin
  if (!originOk || !hostAllowed(req.headers.host, addresses, os.hostname())) {
    return reply(res, 403, 'text/plain; charset=utf-8', 'forbidden', head)
  }
  if (post) {
    try {
      const parsed = new URL(req.url || '/', 'http://remote.invalid')
      const parts = parsed.pathname
        .split('/')
        .filter(Boolean)
        .map((p) => decodeURIComponent(p))
      const lang = pageLanguage(req.headers['accept-language'], sources.uiLanguage())
      if (
        parts.length === 4 &&
        sameToken(parts[0]) &&
        parts[1] === 'chat' &&
        parts[3] === 'send' &&
        isRemoteId(parts[2])
      ) {
        void handleSend(req, res, lang, `/${encodeURIComponent(parts[0])}`, parts[2])
        return
      }
      if (
        parts.length === 4 &&
        sameToken(parts[0]) &&
        parts[1] === 'pane' &&
        parts[3] === 'answer' &&
        isRemoteId(parts[2])
      ) {
        void handleAnswer(req, res, lang, `/${encodeURIComponent(parts[0])}`, parts[2])
        return
      }
    } catch {}
    return reply(res, 404, 'text/plain; charset=utf-8', 'not found', false)
  }
  let out: { status: number; type: string; body: string }
  try {
    const lang = pageLanguage(req.headers['accept-language'], sources.uiLanguage())
    out = routeRemote(req.method || 'GET', req.url || '/', lang)
  } catch {
    out = { status: 400, type: 'text/plain; charset=utf-8', body: 'bad request' }
  }
  reply(res, out.status, out.type, out.body, head)
}

export async function startRemoteView(): Promise<RemoteInfo> {
  if (!server) {
    token = randomBytes(32).toString('hex')
    const srv = http.createServer(handle)
    srv.headersTimeout = 30_000
    await new Promise<void>((resolve, reject) => {
      srv.once('error', reject)
      srv.listen(0, '0.0.0.0', () => resolve())
    })
    server = srv
    port = (srv.address() as { port: number }).port
  }
  return remoteViewInfo()
}

export function stopRemoteView(): void {
  if (!server) return
  server.close()
  server.closeAllConnections?.()
  server = undefined
  port = undefined
  token = ''
}

export function remoteViewInfo(): RemoteInfo {
  if (!server || !port) return { running: false, urls: [] }
  const addresses = lanAddresses(os.networkInterfaces())
  const hosts = addresses.length ? addresses : ['127.0.0.1']
  return { running: true, port, urls: hosts.map((h) => `http://${h}:${port}/${token}`) }
}
