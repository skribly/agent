/*
 * Tests moving and repairing sessions in the renderer against a stubbed bridge: a chat moves to another project with its
 * messages and gives them to its agent with the next message, a busy chat or a missing project folder moves nothing, a
 * chat of the panel takes the app to its project, a session in the panes leaves its old workspace, and a repair can be
 * given up in the folder picker or in the question about a working agent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TerminalInfo } from '../src/shared/types'
import type * as Chats from '../src/renderer/src/store/chats'
import type * as App from '../src/renderer/src/store/app'
import type * as Layout from '../src/renderer/src/store/layout'
import type * as Folder from '../src/renderer/src/store/session-folder'

const calls: { method: string; args: unknown[] }[] = []
let missing: string[] = []
let picked: string | null = null
let answer = true
let store: typeof Chats
let app: typeof App
let layout: typeof Layout
let folder: typeof Folder

const called = (method: string) => calls.filter((c) => c.method === method).map((c) => c.args)
const chat = (patch: Partial<Chats.Chat> = {}): Chats.Chat => ({
  id: 'c',
  agent: 'claude',
  cwd: '/work/shop',
  projectId: 'shop',
  sessionId: 'old-session',
  title: 'Stop times',
  messages: [
    { role: 'user', text: 'Fix the rounding', head: 'abc1234' },
    { role: 'agent', text: 'It happens twice.' }
  ],
  busy: false,
  allowEdits: false,
  ...patch
})
const only = () => store.useChats.getState().chats[0]
const terminal = (patch: Partial<TerminalInfo> = {}) =>
  ({ id: 't1', title: 'Import', cwd: '/gone', cwdMissing: true, status: 'idle', ...patch }) as TerminalInfo

const answers: Record<string, (...args: never[]) => unknown> = {
  foldersMissing: (list: string[]) => list.filter((f) => missing.includes(f)),
  pickFolder: () => picked,
  scratchDir: () => '/data/scratch/one',
  termRepairFolder: (id: string, fix: { path?: string }) => terminal({ id, cwd: fix.path ?? '/gone' }),
  termList: () => []
}

beforeEach(async () => {
  vi.resetModules()
  calls.length = 0
  missing = []
  picked = null
  answer = true
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false }),
    confirm: () => answer,
    skribly: {
      platform: 'linux',
      on: () => () => undefined,
      invoke: async (method: string, ...args: unknown[]) => {
        calls.push({ method, args })
        return answers[method]?.(...(args as never[]))
      }
    }
  })
  store = await import('../src/renderer/src/store/chats')
  app = await import('../src/renderer/src/store/app')
  layout = await import('../src/renderer/src/store/layout')
  folder = await import('../src/renderer/src/store/session-folder')
  app.useApp.setState({
    projectId: 'shop',
    projects: [
      { id: 'shop', name: 'Shop', path: '/work/shop' },
      { id: 'site', name: 'Site $&', path: '/work/site' }
    ] as never
  })
})

afterEach(() => vi.unstubAllGlobals())

describe('moving a chat to another project', () => {
  it('keeps the conversation and hands it to the agent with the next message', async () => {
    store.useChats.setState({ chats: [chat()] })
    await folder.moveChat('c', 'site')
    expect(only()).toMatchObject({ projectId: 'site', cwd: '/work/site', scratch: false, title: 'Stop times' })
    expect(only().messages.map((m) => m.text)).toEqual(['Fix the rounding', 'It happens twice.'])
    expect(only().messages.some((m) => m.head)).toBe(false)
    expect(app.useApp.getState().toasts.at(-1)?.text).toContain('Site $&')

    await store.useChats.getState().send('c', 'Go on')
    const [sent] = called('chatSend')[0] as [{ cwd: string; text: string; sessionId?: string }]
    expect(sent.cwd).toBe('/work/site')
    expect(sent.sessionId).toBeUndefined()
    expect(sent.text).toContain('Fix the rounding')
    expect(sent.text).toContain('It happens twice.')
    expect(sent.text).toContain('Go on')
  })

  it('gives a moved side chat both its own turns and the end of the main conversation', async () => {
    const side = { of: 'main', title: 'Main', context: 'Agent: the main answer' }
    store.useChats.setState({ chats: [chat({ side })] })
    await folder.moveChat('c', 'site')
    await store.useChats.getState().send('c', 'Go on')
    const [sent] = called('chatSend')[0] as [{ text: string }]
    expect(sent.text).toContain('the main answer')
    expect(sent.text).toContain('Fix the rounding')
  })

  it('takes the app to the new project for a chat of the panel and selects the chat there', async () => {
    store.useChats.setState({ chats: [chat({ dock: true })] })
    await folder.moveChat('c', 'site')
    expect(app.useApp.getState().projectId).toBe('site')
    expect(store.useChats.getState().focusId).toBe('c')
  })

  it('takes a chat out of its old workspace and asks to show it, without changing the project of the app', async () => {
    store.useChats.setState({ chats: [chat()] })
    layout.useLayout.setState({ loaded: true })
    layout.useLayout.getState().place({ type: 'chat', id: 'c' }, '/work/shop')
    await folder.moveChat('c', 'site')
    expect(layout.useLayout.getState().locate('c')).toBeUndefined()
    expect(app.useApp.getState().focusTerminal).toBe('c')
    expect(app.useApp.getState().projectId).toBe('shop')
  })

  it.each([
    ['takes the place set by hand from a session that changes its list', { order: 1 }, [['c', { order: null }]]],
    ['leaves the place of a session of a group', { order: 1, group: 'release' }, []]
  ])('%s', async (_name, park, changes) => {
    store.useChats.setState({ chats: [chat()] })
    app.useApp.setState({ parks: { c: park } })
    layout.useLayout.setState({ loaded: true })
    layout.useLayout.getState().place({ type: 'chat', id: 'c' }, '/work/shop')
    await folder.moveChat('c', 'site')
    expect(called('sessionPark')).toEqual(changes)
  })

  it('moves nothing while the agent answers, to an unknown project or to a project without a folder', async () => {
    store.useChats.setState({ chats: [chat({ busy: true })] })
    await expect(folder.moveChat('c', 'site')).rejects.toThrow('Poczekaj, aż agent skończy odpowiedź.')
    const idle = chat()
    store.useChats.setState({ chats: [idle] })
    await expect(folder.moveChat('c', 'nope')).rejects.toThrow('Nie znaleziono projektu.')
    missing = ['/work/site']
    await expect(folder.moveChat('c', 'site')).rejects.toThrow('Nie ma takiego folderu: /work/site')
    expect(only()).toBe(idle)
  })
})

describe('repairing a chat whose folder is gone', () => {
  it('checks the folder again and changes nothing', async () => {
    const before = chat()
    store.useChats.setState({ chats: [before] })
    missing = ['/work/shop']
    await expect(folder.repairChat('c', 'retry')).rejects.toThrow('Folderu nadal nie ma: /work/shop')
    missing = []
    expect(await folder.repairChat('c', 'retry')).toBe(true)
    expect(only()).toBe(before)
  })

  it('goes on in the chosen folder, in its project when it belongs to one', async () => {
    store.useChats.setState({ chats: [chat()] })
    expect(await folder.repairChat('c', 'folder')).toBe(false)
    expect(only().cwd).toBe('/work/shop')
    picked = '/elsewhere'
    expect(await folder.repairChat('c', 'folder')).toBe(true)
    expect(only()).toMatchObject({ cwd: '/elsewhere', projectId: 'shop', scratch: false, forked: true })
    picked = '/work/site/docs'
    await folder.repairChat('c', 'folder')
    expect(only()).toMatchObject({ cwd: '/work/site/docs', projectId: 'site' })
  })

  it('goes on without the project in an empty folder', async () => {
    store.useChats.setState({ chats: [chat({ dock: true })] })
    await folder.repairChat('c', 'detach')
    expect(only()).toMatchObject({ cwd: '/data/scratch/one', scratch: true, sessionId: undefined })
    expect(only().projectId).toBeUndefined()
    expect(only().messages).toHaveLength(2)
  })
})

describe('repairing a terminal whose folder is gone', () => {
  it('asks before it restarts a pane with a working agent', async () => {
    answer = false
    expect(await folder.repairTerminal(terminal({ agent: 'claude', status: 'working' }), 'detach')).toBe(false)
    expect(called('termRepairFolder')).toEqual([])
    answer = true
    expect(await folder.repairTerminal(terminal({ agent: 'claude', status: 'working' }), 'detach')).toBe(true)
    expect(called('termRepairFolder')).toEqual([['t1', { action: 'detach' }]])
  })

  it('moves the pane to the workspace of its new folder and leaves it in place in the same one', async () => {
    layout.useLayout.setState({ loaded: true })
    layout.useLayout.getState().place({ type: 'term', id: 't1' }, '/gone')
    await folder.repairTerminal(terminal(), 'retry')
    expect(layout.useLayout.getState().locate('t1')).toBeDefined()
    expect(await folder.repairTerminal(terminal(), 'folder')).toBe(false)
    picked = '/work/site'
    await folder.repairTerminal(terminal(), 'folder')
    expect(called('termRepairFolder').at(-1)).toEqual(['t1', { action: 'folder', path: '/work/site' }])
    expect(layout.useLayout.getState().locate('t1')).toBeUndefined()
    expect(app.useApp.getState().focusTerminal).toBe('t1')
  })
})
