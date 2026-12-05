/*
 * Tests of the plugin page view (src/main/plugin-host/page-view.ts) with a fake Electron view and a session that
 * resolves only when the test says so: a plugin disabled while its page view is being created, a close of that plugin
 * during creation and a second show during the first one all end with no stray view, and a close by name removes the
 * shown view of that plugin only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  views: [] as Array<{ closed: boolean; url?: string; visible: boolean }>,
  children: new Set<unknown>(),
  sessions: [] as Array<() => void>
}))

vi.mock('electron', () => ({
  app: { isPackaged: false },
  WebContentsView: class {
    record = { closed: false, url: undefined as string | undefined, visible: true }
    webContents = {
      isDestroyed: () => this.record.closed,
      close: () => void (this.record.closed = true),
      on: () => undefined,
      once: () => undefined,
      focus: () => undefined,
      loadURL: async (url: string) => void (this.record.url = url)
    }
    constructor() {
      state.views.push(this.record)
    }
    setBackgroundColor() {}
    setVisible(visible: boolean) {
      this.record.visible = visible
    }
    setBounds() {}
  }
}))

vi.mock('../src/main/plugin-host/runtime', () => ({
  lockContents: () => undefined,
  pluginSession: () => new Promise<object>((resolve) => state.sessions.push(() => resolve({})))
}))

const { closePluginPage, setPluginPageHost, showPluginPage } = await import('../src/main/plugin-host/page-view')

const owner = {
  isDestroyed: () => false,
  once: () => undefined,
  webContents: { on: () => undefined, getZoomFactor: () => 1, focus: () => undefined },
  contentView: {
    addChildView: (view: unknown) => void state.children.add(view),
    removeChildView: (view: unknown) => void state.children.delete(view)
  }
}

const RECT = { x: 0, y: 0, width: 100, height: 100 }
const open = () => state.views.filter((v) => !v.closed)
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  closePluginPage()
  state.views.length = 0
  state.children.clear()
  state.sessions.length = 0
  setPluginPageHost(() => owner as never)
})

describe('the plugin page view', () => {
  it('shows an enabled plugin page in its own view and closes it by name', async () => {
    const shown = showPluginPage({ name: 'board', file: 'views/a.html', base: '/x', rect: RECT, enabled: () => true })
    state.sessions[0]?.()
    await shown
    expect(open()).toHaveLength(1)
    expect(open()[0]?.url).toBe('skribly-plugin://board/views/a.html')
    closePluginPage('other')
    expect(open()).toHaveLength(1)
    closePluginPage('board')
    expect(open()).toHaveLength(0)
    expect(state.children.size).toBe(0)
  })

  it('leaves no view when the plugin is disabled while its view is being created', async () => {
    let enabled = true
    const shown = showPluginPage({
      name: 'board',
      file: 'views/a.html',
      base: '/x',
      rect: RECT,
      enabled: () => enabled
    })
    enabled = false
    state.sessions[0]?.()
    await shown
    await settle()
    expect(open()).toHaveLength(0)
    expect(state.children.size).toBe(0)
  })

  it('cancels a view that is still being created when that plugin is closed', async () => {
    const shown = showPluginPage({ name: 'board', file: 'views/a.html', base: '/x', rect: RECT, enabled: () => true })
    closePluginPage('board')
    state.sessions[0]?.()
    await shown
    expect(state.views).toHaveLength(0)
    expect(state.children.size).toBe(0)
  })

  it('keeps only the last of two pages shown one after the other', async () => {
    const first = showPluginPage({ name: 'board', file: 'views/a.html', base: '/x', rect: RECT, enabled: () => true })
    const second = showPluginPage({ name: 'notes', file: 'views/b.html', base: '/x', rect: RECT, enabled: () => true })
    state.sessions[1]?.()
    state.sessions[0]?.()
    await Promise.all([first, second])
    expect(open().map((v) => v.url)).toEqual(['skribly-plugin://notes/views/b.html'])
    expect(state.children.size).toBe(1)
  })
})
