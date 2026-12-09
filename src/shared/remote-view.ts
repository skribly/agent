/*
 * The pages of the read-only remote view: a phone or a browser on the same local network opens a link with a secret
 * token and follows the chat threads and terminal panes of this computer. This module only shapes and renders the data,
 * without Electron or the network, so it is tested on plain Node.
 *
 * The page is plain HTML with a meta refresh, so it needs no script and allows a strict Content-Security-Policy.
 * Every text that comes from a chat or a terminal is escaped before it is written into the page. The page speaks Polish
 * when the browser asks for Polish first, otherwise English; the buttons of the Settings page use the interface texts.
 * The network rules live here too: only private IPv4 addresses (10/8, 172.16/12, 192.168/16) count as the local
 * network, a request is answered only from such an address or loopback, and a small limiter counts wrong links.
 */

export type RemoteRole = 'user' | 'agent' | 'tool' | 'error'

export interface RemoteMessage {
  role: RemoteRole
  text: string
}

export interface RemoteChatSummary {
  id: string
  title: string
  agent: string
  busy: boolean
}

export interface RemoteChat extends RemoteChatSummary {
  messages: RemoteMessage[]
}

export interface RemotePaneSummary {
  id: string
  title: string
  kind: string
  status: string
}

export interface RemotePane extends RemotePaneSummary {
  screen: string
}

export interface RemoteInfo {
  running: boolean
  port?: number
  urls: string[]
}

export type PageLang = 'pl' | 'en'

const MAX_MESSAGES = 200
const MAX_TEXT = 20_000
const ID = /^[\w.-]{1,120}$/

export const isRemoteId = (id: string): boolean => ID.test(id)

const clip = (text: string): string => (text.length > MAX_TEXT ? `…${text.slice(text.length - MAX_TEXT)}` : text)

const str = (value: unknown): string => (typeof value === 'string' ? value : '')

const ROLES: readonly RemoteRole[] = ['user', 'agent', 'tool', 'error']

export function parseRemoteChats(raw: unknown, busy: (id: string) => boolean): RemoteChat[] {
  if (!Array.isArray(raw)) return []
  const out: RemoteChat[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const c = item as Record<string, unknown>
    const id = str(c.id)
    if (!isRemoteId(id)) continue
    const messages: RemoteMessage[] = []
    if (Array.isArray(c.messages)) {
      for (const m of c.messages.slice(-MAX_MESSAGES)) {
        if (!m || typeof m !== 'object') continue
        const msg = m as Record<string, unknown>
        const role = ROLES.find((r) => r === msg.role)
        const text = str(msg.text)
        if (role && text) messages.push({ role, text: clip(text) })
      }
    }
    out.push({
      id,
      title: str(c.title) || id,
      agent: str(c.agent),
      busy: busy(id),
      messages
    })
  }
  return out
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function pageLanguage(accept: string | undefined, ui: string): PageLang {
  for (const part of String(accept || '').split(',')) {
    const tag = part.split(';')[0].trim().toLowerCase()
    if (tag === 'pl' || tag.startsWith('pl-')) return 'pl'
    if (tag === 'en' || tag.startsWith('en-')) return 'en'
    if (tag && tag !== '*') return 'en'
  }
  return ui.toLowerCase().startsWith('pl') ? 'pl' : 'en'
}

const WORDS = {
  pl: {
    title: 'Skribly — podgląd zdalny',
    chats: 'Wątki czatu',
    panes: 'Panele terminala',
    empty: 'Nic jeszcze nie ma.',
    working: 'pracuje',
    idle: 'bezczynny',
    back: 'Wszystkie sesje',
    you: 'Ty',
    agent: 'Agent',
    tool: 'Narzędzie',
    error: 'Błąd',
    note: 'Tylko odczyt. Strona odświeża się co 4 sekundy i działa, dopóki aplikacja jest otwarta.'
  },
  en: {
    title: 'Skribly — remote view',
    chats: 'Chat threads',
    panes: 'Terminal panes',
    empty: 'Nothing here yet.',
    working: 'working',
    idle: 'idle',
    back: 'All sessions',
    you: 'You',
    agent: 'Agent',
    tool: 'Tool',
    error: 'Error',
    note: 'Read-only. The page refreshes every 4 seconds and works while the app is open.'
  }
} as const

const STYLE = `
:root{color-scheme:light dark;--bg:#fff;--fg:#1d1d1f;--muted:#6e6e73;--card:#f5f5f7;--line:#d2d2d7;--accent:#0a66c2}
@media (prefers-color-scheme:dark){:root{--bg:#111;--fg:#eee;--muted:#9a9aa0;--card:#1c1c1e;--line:#333;--accent:#6cb4ff}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.45 system-ui,-apple-system,sans-serif}
main{max-width:860px;margin:0 auto;padding:16px}
h1{font-size:20px;margin:0 0 12px}h2{font-size:16px;margin:20px 0 8px;color:var(--muted)}
ul{list-style:none;padding:0;margin:0;display:grid;gap:8px}
li a{display:flex;justify-content:space-between;gap:12px;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:inherit;text-decoration:none}
.badge{font-size:13px;color:var(--muted);white-space:nowrap}.busy{color:var(--accent);font-weight:600}
.msg{padding:10px 12px;border-radius:10px;background:var(--card);margin:8px 0}
.msg b{display:block;font-size:13px;color:var(--muted);margin-bottom:4px}
.msg.user{border-left:3px solid var(--accent)}.msg.error{border-left:3px solid #c00}
.msg.tool{font-size:14px;color:var(--muted)}
pre{white-space:pre-wrap;word-break:break-word;margin:0;font:inherit}
pre.screen{font:13px/1.35 ui-monospace,Menlo,Consolas,monospace;background:#000;color:#ddd;padding:12px;border-radius:10px;overflow-x:auto}
.note{font-size:13px;color:var(--muted);margin-top:24px}a.back{color:var(--accent);font-size:14px}
`

function page(lang: PageLang, title: string, refresh: boolean, body: string): string {
  const w = WORDS[lang]
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
${refresh ? '<meta http-equiv="refresh" content="4">\n' : ''}<title>${escapeHtml(title || w.title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${body}
<p class="note">${escapeHtml(w.note)}</p>
</main>
</body>
</html>
`
}

const href = (base: string, path: string): string => escapeHtml(`${base}${path}`)

export function renderList(
  lang: PageLang,
  base: string,
  chats: RemoteChatSummary[],
  panes: RemotePaneSummary[]
): string {
  const w = WORDS[lang]
  const chatItems = chats
    .map(
      (c) =>
        `<li><a href="${href(base, `/chat/${encodeURIComponent(c.id)}`)}"><span>${escapeHtml(c.title)}${c.agent ? ` <small class="badge">${escapeHtml(c.agent)}</small>` : ''}</span><span class="badge${c.busy ? ' busy' : ''}">${escapeHtml(c.busy ? w.working : w.idle)}</span></a></li>`
    )
    .join('\n')
  const paneItems = panes
    .map(
      (p) =>
        `<li><a href="${href(base, `/pane/${encodeURIComponent(p.id)}`)}"><span>${escapeHtml(p.title)}${p.kind ? ` <small class="badge">${escapeHtml(p.kind)}</small>` : ''}</span><span class="badge">${escapeHtml(p.status)}</span></a></li>`
    )
    .join('\n')
  const body = `<h1>${escapeHtml(w.title)}</h1>
<h2>${escapeHtml(w.chats)}</h2>
${chatItems ? `<ul>\n${chatItems}\n</ul>` : `<p class="badge">${escapeHtml(w.empty)}</p>`}
<h2>${escapeHtml(w.panes)}</h2>
${paneItems ? `<ul>\n${paneItems}\n</ul>` : `<p class="badge">${escapeHtml(w.empty)}</p>`}`
  return page(lang, w.title, true, body)
}

export function renderChat(lang: PageLang, base: string, chat: RemoteChat): string {
  const w = WORDS[lang]
  const label: Record<RemoteRole, string> = { user: w.you, agent: w.agent, tool: w.tool, error: w.error }
  const messages = chat.messages
    .map((m) => `<div class="msg ${m.role}"><b>${escapeHtml(label[m.role])}</b><pre>${escapeHtml(m.text)}</pre></div>`)
    .join('\n')
  const body = `<a class="back" href="${href(base, '/')}">← ${escapeHtml(w.back)}</a>
<h1>${escapeHtml(chat.title)} <span class="badge${chat.busy ? ' busy' : ''}">${escapeHtml(chat.busy ? w.working : w.idle)}</span></h1>
${messages || `<p class="badge">${escapeHtml(w.empty)}</p>`}`
  return page(lang, chat.title, true, body)
}

export function renderPane(lang: PageLang, base: string, pane: RemotePane): string {
  const w = WORDS[lang]
  const body = `<a class="back" href="${href(base, '/')}">← ${escapeHtml(w.back)}</a>
<h1>${escapeHtml(pane.title)} <span class="badge">${escapeHtml(pane.status)}</span></h1>
${pane.screen.trim() ? `<pre class="screen">${escapeHtml(clip(pane.screen))}</pre>` : `<p class="badge">${escapeHtml(w.empty)}</p>`}`
  return page(lang, pane.title, true, body)
}

export function isPrivateIPv4(address: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address)
  if (!m) return false
  const [a, b] = [Number(m[1]), Number(m[2])]
  if ([a, b, Number(m[3]), Number(m[4])].some((n) => n > 255)) return false
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

export function lanAddresses(
  interfaces: Record<string, Array<{ address: string; family: string | number; internal: boolean }> | undefined>
): string[] {
  const out: string[] = []
  for (const list of Object.values(interfaces)) {
    for (const net of list || []) {
      const v4 = net.family === 'IPv4' || net.family === 4
      if (!v4 || net.internal || !isPrivateIPv4(net.address)) continue
      if (!out.includes(net.address)) out.push(net.address)
    }
  }
  return out
}

export function peerAllowed(remote: string | undefined): boolean {
  if (!remote) return false
  const address = remote.toLowerCase().startsWith('::ffff:') ? remote.slice(7) : remote
  return address === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(address) || isPrivateIPv4(address)
}

export interface Limiter {
  count(key: string): void
  over(key: string): boolean
}

export function createLimiter(max: number, windowMs: number, now: () => number = Date.now): Limiter {
  let windowStart = now()
  let counts = new Map<string, number>()
  const roll = (): void => {
    if (now() - windowStart >= windowMs) {
      windowStart = now()
      counts = new Map()
    }
  }
  return {
    count(key) {
      roll()
      if (counts.size >= 10_000 && !counts.has(key)) return
      counts.set(key, (counts.get(key) || 0) + 1)
    },
    over(key) {
      roll()
      return (counts.get(key) || 0) >= max
    }
  }
}
