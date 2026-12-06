/*
 * Tests that the setting "no network calls by the app" really stops the calls that start in the main process:
 * nothing is sent, the answer is a calm NetworkOffError, loopback stays open, and with the setting off (the default)
 * every call goes out as before. The setting is read through services/settings.ts, as in the app. Apart from the
 * setting, the translator never sends the texts of Polish or an installed language (English included) anywhere.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
const stored: { settings: Record<string, unknown> } = { settings: {} }
vi.mock('../src/main/store', () => ({
  readJson: (name: string, fallback: unknown) =>
    name === 'settings' ? { ...(fallback as object), ...stored.settings } : fallback,
  writeJson: (name: string, value: unknown) => value,
  dataDir: () => '/tmp/skribly-test-data',
  getSecret: () => undefined,
  hasSecret: () => false,
  setSecret: () => undefined
}))
const run = vi.fn<() => Promise<{ code: number; stdout: string; stderr: string }>>(async () => ({
  code: 0,
  stdout: '',
  stderr: ''
}))
const which = vi.fn<(tool: string) => string | undefined>(() => undefined)
vi.mock('../src/main/env', () => ({ run, which }))

const { NETWORK_OFF_MESSAGE, NetworkOffError } = await import('../src/main/services/network')
const { getSettings } = await import('../src/main/services/settings')
const { request } = await import('../src/main/services/trackers/http')
const { push, pull } = await import('../src/main/services/git')
const { marketSearch } = await import('../src/main/services/themes')
const { vcsConnect } = await import('../src/main/services/vcs')
const { pluginInstall } = await import('../src/main/services/integrations')
const { i18nOnline, i18nTranslate } = await import('../src/main/services/i18n')

const fetchMock = vi.fn<() => Promise<Response>>(
  async () => new Response('{"ok":true,"extensions":[]}', { status: 200 })
)

beforeEach(() => {
  stored.settings = {}
  fetchMock.mockClear()
  run.mockClear()
  which.mockReset()
  which.mockReturnValue(undefined)
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('the setting', () => {
  it('is off by default', () => {
    expect(getSettings().networkOff).toBe(false)
  })
})

describe('with the setting on', () => {
  beforeEach(() => {
    stored.settings = { networkOff: true }
  })

  it('sends no tracker request and keeps the token in the process', async () => {
    await expect(
      request('https://tracker.example/api/v1/tasks', { headers: { Authorization: 'Bearer secret' } })
    ).rejects.toThrow(NETWORK_OFF_MESSAGE)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('answers with NetworkOffError, not with a connection failure', async () => {
    await expect(request('https://tracker.example/x')).rejects.toBeInstanceOf(NetworkOffError)
  })

  it('still reaches a tracker on localhost', async () => {
    await expect(request('http://localhost:8100/api/v1/tasks')).resolves.toBeDefined()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not search the theme market', async () => {
    await expect(marketSearch('dark')).rejects.toBeInstanceOf(NetworkOffError)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not run git push or git pull', async () => {
    await expect(push('/tmp/repo')).rejects.toBeInstanceOf(NetworkOffError)
    await expect(pull('/tmp/repo')).rejects.toBeInstanceOf(NetworkOffError)
    expect(run).not.toHaveBeenCalled()
  })

  it('does not ask glab for a token through the server', async () => {
    which.mockReturnValue('/usr/bin/glab')
    await expect(vcsConnect({ kind: 'gitlab', url: 'https://gitlab.example', source: 'glab' })).rejects.toBeInstanceOf(
      NetworkOffError
    )
    expect((run.mock.calls as unknown as Array<[string, string[]]>).some((c) => c[1].includes('--show-token'))).toBe(
      false
    )
  })

  it('does not run claude plugin install', async () => {
    await expect(pluginInstall({ id: 'x@market', scope: 'user' })).rejects.toBeInstanceOf(NetworkOffError)
    expect(run).not.toHaveBeenCalled()
  })

  it('reports no internet to the translator and translates nothing new', async () => {
    expect(await i18nOnline()).toBe(false)
    expect(await i18nTranslate('de', ['Zapisz projekt jeszcze raz'])).toEqual({})
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('with the setting off', () => {
  it('never sends the texts of Polish or an installed language, English included, to the translators', async () => {
    const answers = await Promise.all(['pl', 'en', 'de', 'ar'].map((lang) => i18nTranslate(lang, ['Zapisz projekt'])))
    expect(answers).toEqual([{}, {}, {}, {}])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends the same requests as before', async () => {
    await request('https://tracker.example/api/v1/tasks', { headers: { Authorization: 'Bearer secret' } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://tracker.example/api/v1/tasks')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret')
    await push('/tmp/repo')
    expect(run).toHaveBeenCalledTimes(1)
  })
})
