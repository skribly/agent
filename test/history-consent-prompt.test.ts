/*
 * Tests of asking the history consent question without taking the focus: with the app window focused the sheet opens
 * on it at once; with the app in the background the question waits for the next focus of an app window and the view
 * that asked loads after the answer; a background read (ask: false) never waits for that question; under the
 * end-to-end switch nothing is asked. No test calls focus on a window or app.focus.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface Win {
  name: string
  focused: boolean
  isDestroyed(): boolean
  isFocused(): boolean
  focus(): void
  show(): void
}

const state = vi.hoisted(() => ({
  settings: { historyConsent: {} as Record<string, boolean> },
  windows: [] as Win[],
  asked: [] as Array<{ parent: string; message: string }>,
  answer: 1,
  stolen: 0
}))

const app = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events')
  return Object.assign(new EventEmitter(), { focus: () => (state.stolen += 1) })
})

vi.mock('electron', () => ({
  app,
  BrowserWindow: {
    getAllWindows: () => state.windows,
    getFocusedWindow: () => state.windows.find((w) => w.focused) ?? null
  },
  dialog: {
    showMessageBox: async (parent: Win, options: { message: string }) => {
      state.asked.push({ parent: parent.name, message: options.message })
      return { response: state.answer }
    }
  }
}))
vi.mock('../src/main/services/settings', () => ({
  getSettings: () => state.settings,
  setSettings: (patch: { historyConsent: Record<string, boolean> }) => Object.assign(state.settings, patch),
  onSettingsChange: () => () => undefined
}))
vi.mock('../src/main/services/agents', () => ({ agentSpec: (id: string) => ({ name: id }) }))
vi.mock('../src/main/services/ui-language', () => ({
  mt: (text: string, ...args: string[]) => args.reduce((s, a, i) => s.replace(`{${i}}`, a), text)
}))
vi.mock('../src/main/services/usage', () => ({ clearUsageCaches: () => undefined }))

const { ensureHistoryConsent } = await import('../src/main/services/history-consent')

const window = (name: string): Win => ({
  name,
  focused: false,
  isDestroyed: () => false,
  isFocused() {
    return this.focused
  },
  focus: () => (state.stolen += 1),
  show: () => (state.stolen += 1)
})

const gainFocus = (win: Win): void => {
  for (const w of state.windows) w.focused = w === win
  app.emit('browser-window-focus', {}, win)
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  vi.stubEnv('SKRIBLY_E2E_QUIET', '')
  state.settings = { historyConsent: {} }
  state.windows = []
  state.asked = []
  state.answer = 1
  state.stolen = 0
})

afterEach(() => {
  vi.unstubAllEnvs()
  app.removeAllListeners()
})

describe('history consent question', () => {
  it('asks at once on the focused app window and never takes the focus', async () => {
    const main = window('main')
    main.focused = true
    state.windows = [main]
    const consent = await ensureHistoryConsent({ ask: true })
    expect(state.asked.map((a) => a.parent)).toEqual(['main', 'main', 'main'])
    expect(consent).toEqual({ claude: true, codex: true, copilot: true })
    expect(state.stolen).toBe(0)
  })

  it('waits while the app is in the background and asks when a window next gains the focus', async () => {
    const main = window('main')
    state.windows = [main]
    state.answer = 0
    let result: unknown
    void ensureHistoryConsent({ ask: true }).then((c) => (result = c))
    await tick()
    expect(state.asked).toEqual([])
    expect(result).toBeUndefined()
    expect(app.listenerCount('browser-window-focus')).toBe(1)
    gainFocus(main)
    await vi.waitFor(() => expect(result).toEqual({ claude: false, codex: false, copilot: false }))
    expect(state.asked).toHaveLength(3)
    expect(state.stolen).toBe(0)
    expect(app.listenerCount('browser-window-focus')).toBe(0)
  })

  it('lets a background read go on while the question waits', async () => {
    state.windows = [window('main')]
    state.settings.historyConsent = { claude: true }
    void ensureHistoryConsent({ ask: true })
    await tick()
    await expect(ensureHistoryConsent({ ask: false })).resolves.toEqual({ claude: true })
    expect(state.asked).toEqual([])
    gainFocus(state.windows[0])
    await vi.waitFor(() => expect(state.asked).toHaveLength(2))
  })

  it('asks nothing with no window open or under the end-to-end switch', async () => {
    await expect(ensureHistoryConsent({ ask: true })).resolves.toEqual({})
    const main = window('main')
    main.focused = true
    state.windows = [main]
    vi.stubEnv('SKRIBLY_E2E_QUIET', '1')
    await expect(ensureHistoryConsent({ ask: true })).resolves.toEqual({})
    expect(state.asked).toEqual([])
    expect(app.listenerCount('browser-window-focus')).toBe(0)
  })
})
