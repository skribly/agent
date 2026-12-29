/*
 * Tests where an answer of a side chat goes (src/renderer/src/components/SideResult.tsx): into the message field of the
 * main chat as a quote, with that chat shown in the agent panel (also when it moved to another project) or in its pane,
 * and nowhere when the main chat is closed, the chat is not a side chat or the answer is empty.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Chat } from '../../src/renderer/src/store/chats'

vi.mock('../../src/renderer/src/lib/api', () => ({ api: {}, on: () => () => undefined }))
vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener: () => undefined }) })

const { addToMain } = await import('../../src/renderer/src/components/SideResult')
const { useApp } = await import('../../src/renderer/src/store/app')
const { useChats } = await import('../../src/renderer/src/store/chats')

const chat = (id: string, more: Partial<Chat> = {}): Chat => ({
  id,
  agent: 'claude',
  cwd: '/demo',
  projectId: 'p1',
  title: id,
  busy: false,
  allowEdits: false,
  messages: [],
  ...more
})
const side = chat('side', { dock: true, side: { of: 'main', title: 'main', context: '' } })
const setProject = vi.fn<(id?: string) => void>()

beforeEach(() => {
  setProject.mockClear()
  useApp.setState({ projectId: 'p1', view: 'code', focusTerminal: undefined, setProject })
  useChats.setState({ chats: [], composerInsert: undefined, focusId: undefined })
})

describe('addToMain', () => {
  it('quotes the answer in the main chat of the agent panel and shows that chat', () => {
    useChats.setState({ chats: [chat('main', { dock: true }), side] })
    addToMain('side', 'Two causes')
    expect(useChats.getState().composerInsert).toMatchObject({
      chatId: 'main',
      chunk: 'Z czatu pobocznego:\n> Two causes\n\n',
      focus: true
    })
    expect(useChats.getState().focusId).toBe('main')
    expect(useApp.getState().view).toBe('code')
    expect(setProject).not.toHaveBeenCalled()
  })

  it('opens the Agents view on the pane of a main chat that is not in the panel', () => {
    useChats.setState({ chats: [chat('main'), side] })
    addToMain('side', 'Two causes')
    expect(useChats.getState().composerInsert?.chatId).toBe('main')
    expect(useChats.getState().focusId).toBeUndefined()
    expect(useApp.getState()).toMatchObject({ view: 'agents', focusTerminal: 'main' })
  })

  it('switches to the project of a main chat of the panel that is in another one', () => {
    useChats.setState({ chats: [chat('main', { dock: true, projectId: 'p2' }), side] })
    addToMain('side', 'Two causes')
    expect(setProject).toHaveBeenCalledWith('p2')
    expect(useChats.getState().focusId).toBe('main')
  })

  it('does nothing while the main chat is in the archive, which takes no message', () => {
    useChats.setState({ chats: [chat('main', { dock: true, archived: { at: 1 } }), side] })
    addToMain('side', 'Two causes')
    expect(useChats.getState().composerInsert).toBeUndefined()
    expect(useApp.getState().view).toBe('code')
  })

  it('does nothing without a main chat or without a text', () => {
    useChats.setState({ chats: [side, chat('other')] })
    addToMain('side', 'Two causes')
    addToMain('other', 'Two causes')
    useChats.setState({ chats: [chat('main', { dock: true }), side] })
    addToMain('side', ' \n')
    expect(useChats.getState().composerInsert).toBeUndefined()
    expect(useApp.getState().view).toBe('code')
  })
})
