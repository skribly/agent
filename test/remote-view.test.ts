/*
 * This test file verifies the read-only remote view: the pages it renders and the local-network HTTP server.
 *
 * The server runs on a real port on this computer, with the chat and pane data replaced by fixed sources. The tests
 * check that it is off until started, that every link needs the token, that only GET and HEAD are answered, and that a
 * request with a foreign Host header or an Origin header is refused.
 */
import http from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
import {
  escapeHtml,
  lanAddresses,
  pageLanguage,
  parseRemoteChats,
  renderChat,
  renderList,
  renderPane,
  type RemotePane
} from '../src/shared/remote-view'
import {
  hostAllowed,
  setRemoteSender,
  setRemoteAnswerer,
  guestShareInfo,
  guestShareStart,
  guestShareStop,
  remoteViewInfo,
  setRemoteSources,
  startRemoteView,
  stopRemoteView
} from '../src/main/services/remote-view'

const chats = [
  {
    id: 'c1',
    title: 'Fix <login>',
    agent: 'claude',
    busy: true,
    messages: [
      { role: 'user' as const, text: 'hello & <b>world</b>' },
      { role: 'agent' as const, text: 'done' }
    ]
  }
]
const panes: Array<RemotePane> = [
  { id: 'p1', title: 'reviewer', kind: 'codex', status: 'working', screen: '<script>alert(1)</script>\n$' }
]

setRemoteSources({ chats: () => chats, panes: () => panes, uiLanguage: () => 'en' })

afterEach(() => {
  stopRemoteView()
  setRemoteSender(undefined)
  setRemoteAnswerer(undefined)
  delete panes[0].approval
})

describe('remote view approvals', () => {
  const approval = {
    question: 'Do you want to run this command?',
    command: 'rm -rf <build>',
    fingerprint: 'fp-1',
    options: [
      { label: 'Yes', kind: 'yes' as const },
      { label: 'No, and tell the agent what to do', kind: 'no' as const }
    ]
  }

  it('shows the question, the command and the choices of a waiting approval', () => {
    const html = renderPane('en', '/tok', { ...panes[0], approval })
    expect(html).toContain('The agent is waiting for your approval')
    expect(html).toContain('rm -rf &lt;build&gt;')
    expect(html).toContain('action="/tok/pane/p1/answer"')
    expect(html).toContain('name="fingerprint" value="fp-1"')
    expect(html).toContain('name="kind" value="yes"')
    expect(html).toContain('name="kind" value="no"')
    expect(renderPane('en', '/tok', panes[0])).not.toContain('<form')
  })

  it('answers a waiting approval with its fingerprint and redirects back', async () => {
    const answers: Array<[string, string, string]> = []
    setRemoteAnswerer(async (id, fp, kind) => {
      answers.push([id, fp, kind])
      return { ok: true }
    })
    panes[0].approval = approval
    const info = await startRemoteView()
    const port = info.port as number
    const token = info.urls[0].split('/').pop() as string
    const res = await get(port, `/${token}/pane/p1/answer`, {
      method: 'POST',
      origin: `http://127.0.0.1:${port}`,
      site: 'same-origin',
      form: 'kind=yes&fingerprint=fp-1'
    })
    expect(res.status).toBe(303)
    expect(res.headers.location).toBe(`/${token}/pane/p1?answered=1`)
    expect(answers).toEqual([['p1', 'fp-1', 'yes']])
    expect((await get(port, `/${token}/pane/p1?answered=1`)).body).toContain('Answer sent to the agent.')
  })

  it('refuses an answer from another site and an unknown choice', async () => {
    const answers: string[] = []
    setRemoteAnswerer(async (_id, _fp, kind) => {
      answers.push(kind)
      return { ok: true }
    })
    const info = await startRemoteView()
    const port = info.port as number
    const token = info.urls[0].split('/').pop() as string
    const results = await Promise.all([
      get(port, `/${token}/pane/p1/answer`, {
        method: 'POST',
        origin: 'https://evil.example',
        form: 'kind=yes&fingerprint=fp-1'
      }),
      get(port, `/${token}/pane/p1/answer`, {
        method: 'POST',
        origin: `http://127.0.0.1:${port}`,
        form: 'kind=always&fingerprint=fp-1'
      }),
      get(port, `/${token}/pane/p1/answer`, { method: 'POST', origin: `http://127.0.0.1:${port}`, form: 'kind=yes' })
    ])
    expect(results.map((r) => r.status)).toEqual([403, 400, 400])
    expect(answers).toEqual([])
  })

  it('says when the question was already answered', async () => {
    setRemoteAnswerer(async () => ({ ok: false, reason: 'already-answered' }))
    const info = await startRemoteView()
    const port = info.port as number
    const token = info.urls[0].split('/').pop() as string
    const res = await get(port, `/${token}/pane/p1/answer`, {
      method: 'POST',
      origin: `http://127.0.0.1:${port}`,
      form: 'kind=no&fingerprint=old'
    })
    expect(res.status).toBe(409)
    expect(res.body).toContain('This question is no longer waiting for an answer.')
  })
})

describe('remote view sending', () => {
  it('shows the form on an idle chat and hides it while the agent works', () => {
    const idle = renderChat('en', '/tok', { ...chats[0], busy: false })
    expect(idle).toContain('action="/tok/chat/c1/send"')
    expect(idle).toContain('<textarea id="text" name="text"')
    expect(idle).not.toContain('http-equiv="refresh"')
    const busy = renderChat('en', '/tok', { ...chats[0], busy: true })
    expect(busy).not.toContain('<form')
  })

  it('sends a message from the form of its own page and redirects back to the chat', async () => {
    const sent: Array<[string, string]> = []
    setRemoteSender(async (chatId, text) => {
      sent.push([chatId, text])
      return 'sent'
    })
    chats[0].busy = false
    const info = await startRemoteView()
    const port = info.port as number
    const token = info.urls[0].split('/').pop() as string
    const res = await get(port, `/${token}/chat/c1/send`, {
      method: 'POST',
      origin: `http://127.0.0.1:${port}`,
      site: 'same-origin',
      form: 'text=hello+from+the+phone'
    })
    expect(res.status).toBe(303)
    expect(res.headers.location).toBe(`/${token}/chat/c1?sent=1`)
    chats[0].busy = true
    expect(sent).toEqual([['c1', 'hello from the phone']])
    const back = await get(port, `/${token}/chat/c1?sent=1`)
    expect(back.body).toContain('Message sent to the agent.')
  })

  it('refuses a POST from another site, without an Origin, or with a foreign fetch site', async () => {
    const sent: string[] = []
    setRemoteSender(async (_id, text) => {
      sent.push(text)
      return 'sent'
    })
    const info = await startRemoteView()
    const port = info.port as number
    const token = info.urls[0].split('/').pop() as string
    const results = await Promise.all([
      get(port, `/${token}/chat/c1/send`, { method: 'POST', origin: 'https://evil.example', form: 'text=x' }),
      get(port, `/${token}/chat/c1/send`, { method: 'POST', form: 'text=x' }),
      get(port, `/${token}/chat/c1/send`, {
        method: 'POST',
        origin: `http://127.0.0.1:${port}`,
        site: 'cross-site',
        form: 'text=x'
      })
    ])
    expect(results.map((r) => r.status)).toEqual([403, 403, 403])
    expect(sent).toEqual([])
  })

  it('needs the token, a known chat and a form body', async () => {
    setRemoteSender(async () => 'sent')
    const info = await startRemoteView()
    const port = info.port as number
    const token = info.urls[0].split('/').pop() as string
    const own = { method: 'POST', origin: `http://127.0.0.1:${port}` }
    const results = await Promise.all([
      get(port, `/${'0'.repeat(64)}/chat/c1/send`, { ...own, form: 'text=x' }),
      get(port, `/${token}/chat/missing/send`, { ...own, form: 'text=x' }),
      get(port, `/${token}/chat/c1/send`, own)
    ])
    expect(results.map((r) => r.status)).toEqual([404, 404, 415])
  })

  it('reports a busy chat, a closed window and an empty message', async () => {
    setRemoteSender(async () => 'no-window')
    chats[0].busy = false
    const info = await startRemoteView()
    const port = info.port as number
    const token = info.urls[0].split('/').pop() as string
    const own = { method: 'POST', origin: `http://127.0.0.1:${port}` }
    const closed = await get(port, `/${token}/chat/c1/send`, { ...own, form: 'text=x' })
    expect(closed.status).toBe(503)
    expect(closed.body).toContain('The app window is closed')
    const empty = await get(port, `/${token}/chat/c1/send`, { ...own, form: 'text=+++' })
    expect(empty.status).toBe(503)
    chats[0].busy = true
    const busy = await get(port, `/${token}/chat/c1/send`, { ...own, form: 'text=x' })
    expect(busy.status).toBe(409)
    expect(busy.body.split('The agent is working.').length - 1).toBe(1)
  })
})

function get(
  port: number,
  path: string,
  opts: { method?: string; host?: string; origin?: string; site?: string; form?: string } = {}
): Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { host: opts.host || `127.0.0.1:${port}` }
    if (opts.origin) headers.origin = opts.origin
    if (opts.site) headers['sec-fetch-site'] = opts.site
    if (opts.form !== undefined) headers['content-type'] = 'application/x-www-form-urlencoded'
    const req = http.request({ host: '127.0.0.1', port, path, method: opts.method || 'GET', headers }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode || 0, body, headers: res.headers }))
    })
    req.on('error', reject)
    req.end(opts.form)
  })
}

describe('remote view pages', () => {
  it('reads saved chats defensively and marks busy chats', () => {
    const parsed = parseRemoteChats(
      [
        {
          id: 'a',
          title: 'A',
          agent: 'codex',
          messages: [{ role: 'user', text: 'x' }, { role: 'weird', text: 'y' }, 5]
        },
        { id: '../x', title: 'bad' },
        null,
        'nope'
      ],
      (id) => id === 'a'
    )
    expect(parsed).toEqual([
      { id: 'a', title: 'A', agent: 'codex', busy: true, messages: [{ role: 'user', text: 'x' }] }
    ])
    expect(parseRemoteChats({}, () => false)).toEqual([])
  })

  it('escapes chat and terminal text in the page', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
    const html = renderList('en', '/tok', chats, panes)
    expect(html).toContain('Fix &lt;login&gt;')
    expect(html).not.toContain('<login>')
    expect(html).toContain('href="/tok/chat/c1"')
    expect(html).toContain('href="/tok/pane/p1"')
  })

  it('picks Polish only when the browser asks for it first', () => {
    expect(pageLanguage('pl-PL,pl;q=0.9,en;q=0.8', 'en')).toBe('pl')
    expect(pageLanguage('en-US,pl;q=0.5', 'pl')).toBe('en')
    expect(pageLanguage('de-DE,pl;q=0.5', 'pl')).toBe('en')
    expect(pageLanguage(undefined, 'pl')).toBe('pl')
    expect(pageLanguage(undefined, 'de')).toBe('en')
  })

  it('lists the IPv4 addresses of the local network, without loopback and link-local', () => {
    expect(
      lanAddresses({
        lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
        eth0: [
          { address: '192.168.1.20', family: 'IPv4', internal: false },
          { address: 'fe80::1', family: 'IPv6', internal: false }
        ],
        wlan0: [{ address: '169.254.3.4', family: 'IPv4', internal: false }]
      })
    ).toEqual(['192.168.1.20'])
  })

  it('accepts only the addresses and the host name of this computer in the Host header', () => {
    expect(hostAllowed('192.168.1.20:5000', ['192.168.1.20'], 'box')).toBe(true)
    expect(hostAllowed('127.0.0.1:5000', [], 'box')).toBe(true)
    expect(hostAllowed('box.local:5000', [], 'box')).toBe(true)
    expect(hostAllowed('[::1]:5000', [], 'box')).toBe(true)
    expect(hostAllowed('10.0.0.9:5000', ['192.168.1.20'], 'box')).toBe(false)
    expect(hostAllowed('evil.example:5000', ['192.168.1.20'], 'box')).toBe(false)
    expect(hostAllowed(undefined, [], 'box')).toBe(false)
  })
})

describe('remote view server', () => {
  it('is off until started and forgets its links when stopped', async () => {
    expect(remoteViewInfo()).toEqual({ running: false, urls: [] })
    const info = await startRemoteView()
    expect(info.running).toBe(true)
    expect(info.port).toBeGreaterThan(0)
    expect(info.urls.length).toBeGreaterThan(0)
    for (const url of info.urls) expect(url).toMatch(/^http:\/\/[\d.]+:\d+\/[0-9a-f]{64}$/)
    stopRemoteView()
    expect(remoteViewInfo()).toEqual({ running: false, urls: [] })
  })

  it('gives a new token every time it starts', async () => {
    const a = await startRemoteView()
    stopRemoteView()
    const b = await startRemoteView()
    expect(a.urls[0].split('/').pop()).not.toBe(b.urls[0].split('/').pop())
  })

  it('shows the list, a chat and a pane only with the token', async () => {
    const info = await startRemoteView()
    const port = info.port as number
    const token = info.urls[0].split('/').pop() as string
    const list = await get(port, `/${token}`)
    expect(list.status).toBe(200)
    expect(list.body).toContain('Fix &lt;login&gt;')
    expect(list.body).toContain('reviewer')
    expect(list.headers['content-security-policy']).toContain("default-src 'none'")
    expect(list.headers['referrer-policy']).toBe('same-origin')
    const chat = await get(port, `/${token}/chat/c1`)
    expect(chat.status).toBe(200)
    expect(chat.body).toContain('hello &amp; &lt;b&gt;world&lt;/b&gt;')
    const pane = await get(port, `/${token}/pane/p1`)
    expect(pane.status).toBe(200)
    expect(pane.body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(pane.body).not.toContain('<script>')
    const state = await get(port, `/${token}/state.json`)
    expect(JSON.parse(state.body)).toEqual({
      chats: [{ id: 'c1', title: 'Fix <login>', agent: 'claude', busy: true }],
      panes: [{ id: 'p1', title: 'reviewer', kind: 'codex', status: 'working' }]
    })
    expect((await get(port, `/${token}/chat/missing`)).status).toBe(404)
    expect((await get(port, '/')).status).toBe(404)
    expect((await get(port, `/${'0'.repeat(64)}`)).status).toBe(404)
    expect((await get(port, `/${token.slice(0, 63)}`)).status).toBe(404)
  })

  it('answers nothing but GET, HEAD and the send form, and refuses a foreign Host or an Origin header', async () => {
    const info = await startRemoteView()
    const port = info.port as number
    const token = info.urls[0].split('/').pop() as string
    const writes = await Promise.all(
      ['POST', 'PUT', 'DELETE', 'PATCH'].map((method) => get(port, `/${token}`, { method }))
    )
    expect(writes.map((r) => r.status)).toEqual([403, 405, 405, 405])
    const head = await get(port, `/${token}`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.body).toBe('')
    expect((await get(port, `/${token}`, { host: `evil.example:${port}` })).status).toBe(403)
    expect((await get(port, `/${token}`, { origin: 'https://evil.example' })).status).toBe(403)
  })

  it('stops answering after it is stopped', async () => {
    const info = await startRemoteView()
    const port = info.port as number
    const token = info.urls[0].split('/').pop() as string
    stopRemoteView()
    await expect(get(port, `/${token}`)).rejects.toThrow(/ECONNREFUSED/)
  })
})

describe('guest share', () => {
  it('gives a guest link for one chat, shows only that chat and takes proposals', async () => {
    const info = await guestShareStart('c1')
    expect(info.shares).toHaveLength(1)
    const share = info.shares[0]
    expect(share.chatId).toBe('c1')
    expect(share.urls[0]).toMatch(/\/guest\/[0-9a-f]{64}$/)
    const port = (remoteViewInfo().port as number) || 0
    const path = new URL(share.urls[0]).pathname
    const page = await get(port, path)
    expect(page.status).toBe(200)
    expect(page.body).toContain('Fix &lt;login&gt;')
    expect(page.body).toContain('You are a guest.')
    expect(page.body).not.toContain('reviewer')
    expect(page.body).not.toContain('/send"')
    const propose = await get(port, `${path}/propose`, {
      method: 'POST',
      origin: `http://127.0.0.1:${port}`,
      site: 'same-origin',
      form: 'text=try+the+other+test'
    })
    expect(propose.status).toBe(303)
    expect(propose.headers.location).toBe(`${path}/?proposed=1`)
    expect(guestShareInfo().proposals.map((p) => [p.chatId, p.text])).toEqual([['c1', 'try the other test']])
    expect((await get(port, `${path}/?proposed=1`)).body).toContain('Proposal sent.')
  })

  it('refuses a proposal from another site, an unknown guest link and the control routes', async () => {
    const info = await guestShareStart('c1')
    const port = remoteViewInfo().port as number
    const path = new URL(info.shares[0].urls[0]).pathname
    const guestToken = path.split('/').pop() as string
    const results = await Promise.all([
      get(port, `${path}/propose`, { method: 'POST', origin: 'https://evil.example', form: 'text=x' }),
      get(port, `/guest/${'0'.repeat(64)}`),
      get(port, `/${guestToken}`),
      get(port, `/${guestToken}/chat/c1`)
    ])
    expect(results.map((r) => r.status)).toEqual([403, 404, 404, 404])
  })

  it('keeps one share per chat, drops its proposals when stopped, and ends all shares with the server', async () => {
    const a = await guestShareStart('c1')
    const b = await guestShareStart('c1')
    expect(b.shares).toHaveLength(1)
    expect(b.shares[0].id).toBe(a.shares[0].id)
    const port = remoteViewInfo().port as number
    const path = new URL(a.shares[0].urls[0]).pathname
    await get(port, `${path}/propose`, { method: 'POST', origin: `http://127.0.0.1:${port}`, form: 'text=one' })
    expect(guestShareInfo().proposals).toHaveLength(1)
    const stopped = guestShareStop(a.shares[0].id)
    expect(stopped).toEqual({ shares: [], proposals: [] })
    await guestShareStart('c1')
    stopRemoteView()
    expect(guestShareInfo()).toEqual({ shares: [], proposals: [] })
  })

  it('limits the proposals waiting for one share', async () => {
    const info = await guestShareStart('c1')
    const port = remoteViewInfo().port as number
    const path = new URL(info.shares[0].urls[0]).pathname
    const own = { method: 'POST', origin: `http://127.0.0.1:${port}` }
    await Array.from({ length: 20 }).reduce<Promise<unknown>>(
      (chain, _item, i) => chain.then(() => get(port, `${path}/propose`, { ...own, form: `text=p${i}` })),
      Promise.resolve()
    )
    const extra = await get(port, `${path}/propose`, { ...own, form: 'text=extra' })
    expect(extra.status).toBe(429)
    expect(extra.body).toContain('Too many proposals are waiting')
    expect(guestShareInfo().proposals).toHaveLength(20)
  })
})
