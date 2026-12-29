/*
 * Tests archiving and Undo in the renderer against a stubbed bridge: an archived chat takes no message from any part of
 * the app, the mark survives a save and a restart, the pin and label travel with it, a working session asks first, and
 * the Undo of a notification brings back what the session had and skips a session that is gone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { patchPark, type SessionParks } from '../src/shared/session-park'
import type { ArchivedTerminal } from '../src/shared/session-archive'
import type { TerminalInfo } from '../src/shared/types'
import type * as Archive from '../src/renderer/src/store/archive'
import type * as Chats from '../src/renderer/src/store/chats'
import type * as App from '../src/renderer/src/store/app'

const calls: { method: string; args: unknown[] }[] = []
let emit: (name: string, payload: unknown) => void = () => undefined
let parks: SessionParks = {}
let terminals: TerminalInfo[] = []
let archived: ArchivedTerminal[] = []
let answer = true
let archive: typeof Archive
let store: typeof Chats
let app: typeof App

const called = (method: string) => calls.filter((c) => c.method === method).map((c) => c.args)
const chat = (patch: Partial<Chats.Chat> = {}): Chats.Chat => ({
  id: 'c',
  agent: 'claude',
  cwd: '/work',
  title: 'Stop times',
  messages: [
    { role: 'user', text: 'Fix it' },
    { role: 'agent', text: 'Done' }
  ],
  busy: false,
  allowEdits: false,
  ...patch
})
const only = () => store.useChats.getState().chats[0]
const lastToast = () => app.useApp.getState().toasts.at(-1)
const undo = async () => {
  lastToast()?.action?.run()
  await vi.advanceTimersByTimeAsync(0)
}
const again = (c: Chats.Chat) => store.restoreChats(JSON.parse(JSON.stringify(store.chatsToSave([c]))))[0]
const act = async (ids: string[], patch: Parameters<typeof archive.offerUndo>[1]) => {
  const before = app.useApp.getState().parks
  await archive.applyPark(ids, () => patch)
  archive.offerUndo(ids, patch, before)
}

const answers: Record<string, (...args: never[]) => unknown> = {
  sessionPark: (id: string, patch: object) => (parks = patchPark(parks, id, patch)),
  termList: () => terminals,
  archiveList: () => archived,
  archiveAdd: (id: string) => {
    terminals = terminals.filter((t) => t.id !== id)
    archived = [{ id, kind: 'claude', cwd: '/work', title: 'T', agentSession: 's', at: 1 }]
    return archived
  },
  archiveRestore: (id: string) => {
    archived = []
    terminals = [{ id, title: 'T' } as TerminalInfo]
    return terminals[0]
  },
  sessionSettleActions: () => ({ ran: false })
}

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  calls.length = 0
  parks = {}
  terminals = []
  archived = []
  answer = true
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false }),
    confirm: () => answer,
    skribly: {
      platform: 'linux',
      on: (listener: typeof emit) => ((emit = listener), () => undefined),
      invoke: async (method: string, ...args: unknown[]) => {
        calls.push({ method, args })
        return answers[method]?.(...(args as never[]))
      }
    }
  })
  store = await import('../src/renderer/src/store/chats')
  app = await import('../src/renderer/src/store/app')
  archive = await import('../src/renderer/src/store/archive')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('an archived chat', () => {
  it('takes no message, shell command or rewind until it is restored', async () => {
    store.useChats.setState({ chats: [chat()] })
    await archive.archiveSession('c')
    const before = only().messages
    const chats = store.useChats.getState()
    await chats.send('c', 'more')
    await chats.runShell('c', 'ls')
    await chats.rewind('c', 0)
    expect(only().messages).toBe(before)
    expect(called('chatSend')).toEqual([])
    expect(called('chatShell')).toEqual([])

    await archive.restoreSession('c')
    await store.useChats.getState().send('c', 'more')
    expect(called('chatSend')).toHaveLength(1)
  })

  it('refuses a message from the phone', async () => {
    store.useChats.setState({ chats: [chat({ archived: { at: 5 } })] })
    emit('remote:send', { requestId: 'r1', chatId: 'c', text: 'hi' })
    await vi.advanceTimersByTimeAsync(0)
    expect(called('remoteSendDone')).toEqual([['r1', false]])
    expect(called('chatSend')).toEqual([])
  })

  it('stays archived after a save and a restart, and a damaged mark means it is not archived', () => {
    expect(again(chat({ archived: { at: 5, park: { pinned: true } } })).archived).toEqual({
      at: 5,
      park: { pinned: true }
    })
    expect(again(chat({ archived: 'yes' as never })).archived).toBeUndefined()
    expect(again(chat()).archived).toBeUndefined()
  })

  it('takes its pin, group and label along and gets them back', async () => {
    parks = { c: { pinned: true, group: 'release', label: 'docs' }, other: { label: 'x' } }
    app.useApp.setState({ parks })
    store.useChats.setState({ chats: [chat()] })
    await archive.archiveSession('c')
    expect(app.useApp.getState().parks).toEqual({ other: { label: 'x' } })
    await undo()
    expect(only().archived).toBeUndefined()
    expect(app.useApp.getState().parks).toEqual({
      other: { label: 'x' },
      c: { pinned: true, group: 'release', label: 'docs' }
    })
  })

  it('is not archived while its agent works, unless the person agrees, and then the answer is stopped', async () => {
    store.useChats.setState({ chats: [chat({ busy: true, queue: [{ text: 'next', files: [] }] })] })
    answer = false
    await archive.archiveSession('c')
    expect(only().archived).toBeUndefined()
    expect(only().busy).toBe(true)
    answer = true
    await archive.archiveSession('c')
    expect(called('chatStop')).toEqual([['c']])
    expect(only()).toMatchObject({ busy: false, queue: undefined })
    expect(only().archived).toBeDefined()
  })

  it('opens in the agent panel with its project, or in the Agents view when the project is gone', async () => {
    const project = { id: 'p1', name: 'Bus', path: '/work' } as never
    app.useApp.setState({ projects: [project] })
    store.useChats.setState({ chats: [chat({ dock: true, projectId: 'p1', archived: { at: 5 } })] })
    await archive.openSession('c')
    expect(app.useApp.getState()).toMatchObject({ projectId: 'p1', dockOpen: true })
    expect(store.useChats.getState().focusId).toBe('c')

    store.useChats.setState({ chats: [chat({ dock: true, projectId: 'gone', archived: { at: 5 } })] })
    await archive.openSession('c')
    expect(only().dock).toBe(false)
    expect(app.useApp.getState().focusTerminal).toBe('c')
  })
})

describe('an archived terminal session', () => {
  it('leaves the list and comes back with Undo', async () => {
    terminals = [{ id: 't', title: 'T', status: 'idle' } as TerminalInfo]
    app.useApp.setState({ terminals })
    await archive.archiveSession('t')
    expect(app.useApp.getState().terminals).toEqual([])
    expect(archive.useArchive.getState().terminals).toHaveLength(1)
    await undo()
    expect(called('archiveRestore')).toEqual([['t']])
    expect(app.useApp.getState().terminals).toHaveLength(1)
    expect(archive.useArchive.getState().terminals).toEqual([])
  })
})

describe('Undo of a session action', () => {
  it('names the session, and does nothing when that session was already restored', async () => {
    store.useChats.setState({ chats: [chat()] })
    await archive.archiveSession('c')
    expect(lastToast()?.text).toBe('Przeniesiono sesję do archiwum: Stop times.')
    await archive.restoreSession('c')
    const before = only()
    await undo()
    expect(only()).toBe(before)
    expect(called('archiveRestore')).toEqual([])
  })

  it('brings a pin back, stays for ten seconds and then goes away', async () => {
    parks = { c: { pinned: true, label: 'docs' } }
    app.useApp.setState({ parks })
    store.useChats.setState({ chats: [chat()] })
    await act(['c'], { pinned: false })
    expect(lastToast()?.action?.label).toBe('Cofnij')
    await undo()
    expect(app.useApp.getState().parks).toEqual({ c: { pinned: true, label: 'docs' } })
    await vi.advanceTimersByTimeAsync(9_000)
    expect(lastToast()).toBeDefined()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(lastToast()).toBeUndefined()
  })

  it('takes back a whole group, each session to its own state, without a session closed meanwhile', async () => {
    parks = { a: { snoozeUntil: 'forever' } }
    app.useApp.setState({ parks })
    store.useChats.setState({ chats: [chat({ id: 'a' }), chat({ id: 'b' }), chat({ id: 'closed' })] })
    await act(['a', 'b', 'closed'], { settledAt: 5 })
    expect(lastToast()?.text).toBe('Oznaczono sesje jako załatwione: 3.')
    store.useChats.getState().close('closed')
    parks = patchPark(parks, 'closed', { settledAt: null })
    await undo()
    expect(app.useApp.getState().parks).toEqual({ a: { snoozeUntil: 'forever' } })
  })

  it('shows nothing for a pin or a label', async () => {
    store.useChats.setState({ chats: [chat()] })
    await act(['c'], { pinned: true })
    await act(['c'], { label: 'docs' })
    expect(app.useApp.getState().toasts).toEqual([])
  })
})
