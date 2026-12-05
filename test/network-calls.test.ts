/*
 * Keeps the privacy sheet (src/shared/privacy.ts) in step with the code of the main process, and the switch "no
 * network calls by the app" in front of every call.
 *
 * The scan reads src/main as text: a new fetch, update check, git or docker command that talks to a server, hidden
 * install terminal, local port or folder outside the data folder fails here until it has an entry in the sheet, and
 * a network call fails until it passes through guard(), netFetch() or networkBlocked() of that entry's id. The gate
 * itself is tested below, and so is the scanner, on a throwaway source tree.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FOLDER_USES, LOCAL_LISTENERS, NETWORK_CALLS, UNREACHED_BY_SWITCH } from '../src/shared/privacy'
import { scanSources } from '../scripts/lib/network-scan.mjs'
import { renderDoc } from '../scripts/privacy-doc.mjs'
import {
  NETWORK_OFF_MESSAGE,
  NetworkOffError,
  guard,
  isLoopback,
  netFetch,
  networkBlocked,
  registerNetworkSwitch
} from '../src/main/services/network'
import en from '../src/renderer/src/i18n/en.json'

const root = path.resolve(__dirname, '..')

const plain = (s: string) => /^[\w.,~/\\%()…-]+(, [\w.,~/\\%()…-]+)*(, port z Ustawień \(domyślnie 9333\))?$/.test(s)

describe('privacy sheet against the code', () => {
  it('names every network call, folder and local port of src/main, each behind the gate', () => {
    expect(scanSources(root)).toEqual([])
  })

  it('has unique ids and real files', () => {
    for (const list of [NETWORK_CALLS, LOCAL_LISTENERS, FOLDER_USES, UNREACHED_BY_SWITCH]) {
      const ids = list.map((e) => e.id)
      expect(new Set(ids).size).toBe(ids.length)
    }
    for (const e of [...NETWORK_CALLS, ...LOCAL_LISTENERS, ...FOLDER_USES])
      for (const f of e.files) expect(fs.existsSync(path.join(root, f))).toBe(true)
  })

  it('has an English text for every sentence of the sheet', () => {
    const dict = en as Record<string, string>
    const texts = [
      ...NETWORK_CALLS.flatMap((e) => [e.title, e.what, e.when, e.why, e.hosts]),
      ...LOCAL_LISTENERS.flatMap((e) => [e.title, e.what, e.when, e.why, e.address]),
      ...FOLDER_USES.flatMap((e) => [e.title, e.what, e.when, e.why, e.paths]),
      ...UNREACHED_BY_SWITCH.flatMap((e) => [e.title, e.text]),
      NETWORK_OFF_MESSAGE
    ]
    expect(texts.filter((t) => !plain(t) && !(t in dict))).toEqual([])
  })

  it('has a reference page that is exactly what scripts/privacy-doc.mjs writes', () => {
    const page = fs.readFileSync(path.join(root, '.docs/reference/privacy.md'), 'utf8')
    expect(page, 'run: node scripts/privacy-doc.mjs, then npx prettier --write .docs/reference/privacy.md').toBe(
      renderDoc(en as Record<string, string>)
    )
  })
})

describe('the scanner', () => {
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'network-scan-'))
  const write = (rel: string, code: string) => {
    fs.mkdirSync(path.dirname(path.join(tree, rel)), { recursive: true })
    fs.writeFileSync(path.join(tree, rel), code)
  }
  const sheet = {
    NETWORK_CALLS: [{ id: 'updates', files: ['src/main/services/a.ts'] }],
    LOCAL_LISTENERS: [],
    FOLDER_USES: []
  }
  afterAll(() => fs.rmSync(tree, { recursive: true, force: true }))

  it('passes a call behind its gate and fails the same call without it', () => {
    write('src/main/services/a.ts', "const r = await netFetch('updates', 'https://x.test')\nvoid net.fetch\n")
    expect(scanSources(tree, sheet)).toEqual([])
    write('src/main/services/a.ts', "const r = await fetch('https://x.test')\n")
    expect(scanSources(tree, sheet).join('\n')).toMatch(/a\.ts: fetch is not named/)
  })

  it('catches a call in a file the sheet does not name, a folder and a port', () => {
    write(
      'src/main/services/b.ts',
      "import os from 'node:os'\nconst h = os.homedir()\nserver.listen(0)\nawait git(c, ['push'])\n"
    )
    const found = scanSources(tree, sheet).join('\n')
    expect(found).toMatch(/b\.ts: git or docker verb/)
    expect(found).toMatch(/b\.ts: home folder/)
    expect(found).toMatch(/b\.ts: http server/)
  })

  it('lets a fetch option of a library client through only when its file is named and gated', () => {
    const client = 'createTrackerClient({ baseUrl: u,\n  fetch: transport })\n'
    write('src/main/services/a.ts', `${client}netFetch('updates', u)\n`)
    expect(scanSources(tree, sheet).filter((p) => p.includes('a.ts'))).toEqual([])
    write('src/main/services/a.ts', client)
    expect(scanSources(tree, sheet).join('\n')).toMatch(/a\.ts: fetch option of a library client is not behind/)
    write('src/main/services/c.ts', `${client}netFetch('updates', u)\n`)
    expect(scanSources(tree, sheet).join('\n')).toMatch(/c\.ts: fetch option of a library client is not named/)
    fs.rmSync(path.join(tree, 'src/main/services/c.ts'))
  })

  it('still counts a shorthand, an argument or a value of fetch as a bare fetch', () => {
    for (const code of ['make({ fetch })\n', 'make(a, fetch)\n', 'const f = ok ? fetch : other\n']) {
      write('src/main/services/a.ts', `${code}netFetch('updates', u)\n`)
      expect(scanSources(tree, sheet).join('\n')).toMatch(/a\.ts: fetch is not named/)
    }
  })

  it('ignores a call that only appears in a comment', () => {
    write(
      'src/main/services/a.ts',
      "// await fetch('https://x.test')\n/* net.fetch */\nconst a = 1\nnetFetch('updates', '')\n"
    )
    expect(scanSources(tree, sheet).filter((p) => p.includes('a.ts'))).toEqual([])
  })
})

describe('the gate', () => {
  beforeEach(() => registerNetworkSwitch(() => false))

  it('lets everything through while the switch is off by default', async () => {
    const transport = vi.fn<() => Promise<Response>>(async () => new Response('ok'))
    await netFetch('trackers', 'https://tracker.example/api', undefined, transport)
    expect(transport).toHaveBeenCalledTimes(1)
    expect(networkBlocked('git-sync')).toBe(false)
  })

  it('sends nothing and answers with a calm error when the switch is on', async () => {
    registerNetworkSwitch(() => true)
    const transport = vi.fn<() => Promise<Response>>(async () => new Response('ok'))
    await expect(
      netFetch('trackers', 'https://tracker.example/api', { headers: { Authorization: 'x' } }, transport)
    ).rejects.toBeInstanceOf(NetworkOffError)
    expect(transport).not.toHaveBeenCalled()
    expect(() => guard('git-sync')).toThrow(NETWORK_OFF_MESSAGE)
    expect(networkBlocked('updates')).toBe(true)
  })

  it('keeps loopback addresses open, because they never leave the machine', async () => {
    registerNetworkSwitch(() => true)
    const transport = vi.fn<() => Promise<Response>>(async () => new Response('ok'))
    await Promise.all(
      ['http://localhost:8100/api', 'http://127.0.0.1:9333/', 'http://[::1]:3000/'].map((url) =>
        netFetch('trackers', url, undefined, transport)
      )
    )
    expect(transport).toHaveBeenCalledTimes(3)
    expect(isLoopback('https://localhost.evil.test/')).toBe(false)
    expect(isLoopback('http://127.0.0.1.evil.test/')).toBe(false)
    expect(isLoopback('http://evil.localhost/')).toBe(false)
    expect(isLoopback('not a url')).toBe(false)
    expect(() => guard('web-audit', 'https://example.com')).toThrow(NetworkOffError)
  })
})

const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } })

describe('redirects', () => {
  const outside = vi.fn<(input: string | URL, init?: RequestInit) => Promise<Response>>(async (input, _init) =>
    new URL(String(input)).hostname === '127.0.0.1' ? redirect('http://192.0.2.1/leak') : new Response('leaked')
  )

  beforeEach(() => {
    outside.mockClear()
  })

  it('ends in NetworkOffError when a loopback page redirects outside with the switch on', async () => {
    registerNetworkSwitch(() => true)
    await expect(
      netFetch('web-audit', 'http://127.0.0.1:9000/', { redirect: 'follow' }, outside)
    ).rejects.toBeInstanceOf(NetworkOffError)
    expect(outside).toHaveBeenCalledTimes(1)
    expect((outside.mock.calls[0][1] as RequestInit).redirect).toBe('manual')
  })

  it('follows loopback redirects, at most five hops', async () => {
    registerNetworkSwitch(() => true)
    const loop = vi.fn<(input: string | URL, init?: RequestInit) => Promise<Response>>(async (input, _init) =>
      redirect(`${String(input)}x`)
    )
    await expect(netFetch('web-audit', 'http://127.0.0.1:9000/', undefined, loop)).rejects.toBeInstanceOf(
      NetworkOffError
    )
    expect(loop).toHaveBeenCalledTimes(6)
    const ok = vi.fn<(input: string | URL, init?: RequestInit) => Promise<Response>>(async (input, _init) =>
      String(input).endsWith('/b') ? new Response('ok') : redirect('http://localhost:9000/b')
    )
    expect(await (await netFetch('web-audit', 'http://127.0.0.1:9000/a', undefined, ok)).text()).toBe('ok')
  })

  it('leaves redirects to the transport with the switch off', async () => {
    registerNetworkSwitch(() => false)
    const response = await netFetch('web-audit', 'http://127.0.0.1:9000/', { redirect: 'follow' }, outside)
    expect(response.status).toBe(302)
    expect(outside).toHaveBeenCalledTimes(1)
    expect((outside.mock.calls[0][1] as RequestInit).redirect).toBe('follow')
  })
})
