/*
 * Tests the door of the chat composer (src/renderer/src/store/composer-door.ts): a key in lines quoted from a file, in
 * a quoted answer or in a prompt put back by a rewind becomes a reference, and its value is held like that of a pasted
 * key, also when the quote was made before the chat was open. A new reference never gets the name of a stored secret.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

let names: string[] = []
const toast = vi.fn<(kind: string, text: string) => void>()
vi.mock('../../src/renderer/src/store/app', () => ({ useApp: { getState: () => ({ toast }) } }))
vi.mock('../../src/renderer/src/lib/api', () => ({
  api: { chatSecrets: async () => names, chatsSet: async () => undefined },
  on: () => () => undefined
}))

const { quoteCode, QUOTE_CHARS } = await import('../../src/shared/chat-quote')
const { useChats } = await import('../../src/renderer/src/store/chats')
const { createComposerDoor } = await import('../../src/renderer/src/store/composer-door')

const key = 'ghp_' + 'a1B2'.repeat(9)
const line = quoteCode({ path: '.env', start: 3, end: 3, code: `GITHUB_VALUE=${key}` })
const open = (): string =>
  useChats.getState().open({ agent: 'claude', cwd: '/x', title: 't', projectId: 'p', allowEdits: false } as never)

const receive = async (chatId: string, door = createComposerDoor(), wanted = () => true) => {
  const got: { text: string; replace?: boolean; focus?: boolean }[] = []
  await door.getState().deliver(chatId, wanted, (text, { replace, focus }) => got.push({ text, replace, focus }))
  return { got, drafts: door.getState().drafts }
}

beforeEach(() => {
  names = []
  toast.mockClear()
  useChats.setState({ chats: [], projectQuote: undefined, composerInsert: undefined })
})

describe('composer door', () => {
  it('holds the key of quoted lines like a pasted one', async () => {
    const id = open()
    useChats.getState().quoteForProject('p', line)
    useChats.getState().deliverQuote(id)
    const { got, drafts } = await receive(id)
    expect(toast).toHaveBeenCalledOnce()
    const pasted = createComposerDoor()
    expect(got).toEqual([{ text: pasted.getState().take(line), replace: undefined, focus: true }])
    expect(got[0].text).toContain('GITHUB_VALUE=$VAULT_GITHUB')
    expect(got[0].text).not.toContain(key)
    expect(drafts).toEqual([{ name: 'VAULT_GITHUB', value: key }])
    expect(drafts).toEqual(pasted.getState().drafts)
  })

  it('does the same for a quote made before the chat was open', async () => {
    useChats.getState().quoteForProject('p', line)
    const id = open()
    useChats.getState().deliverQuote(id)
    const { got, drafts } = await receive(id)
    expect(got[0].text).not.toContain(key)
    expect(drafts).toEqual([{ name: 'VAULT_GITHUB', value: key }])
    expect(JSON.stringify(useChats.getState())).not.toContain(key)
  })

  it('covers a quoted answer and a prompt put back by a rewind', async () => {
    const id = open()
    useChats.getState().quoteInto(id, `use ${key}`)
    expect((await receive(id)).got[0].text).toBe('> use $VAULT_GITHUB\n\n')
    useChats.getState().patch(id, {
      messages: [
        { role: 'user', text: `try ${key}` },
        { role: 'agent', text: 'done' }
      ]
    })
    await useChats.getState().rewind(id, 0)
    expect((await receive(id)).got).toEqual([{ text: 'try $VAULT_GITHUB', replace: true, focus: undefined }])
  })

  it('knows the stored names before it names a key', async () => {
    names = ['VAULT_GITHUB']
    const id = open()
    useChats.getState().quoteInto(id, key)
    expect((await receive(id)).drafts).toEqual([{ name: 'VAULT_GITHUB_2', value: key }])
  })

  it('delivers once, only to its own chat, and leaves the text when the composer is gone', async () => {
    const id = open()
    useChats.getState().quoteInto(id, 'words')
    expect((await receive('other')).got).toEqual([])
    expect((await receive(id, createComposerDoor(), () => false)).got).toEqual([])
    expect((await receive(id)).got).toHaveLength(1)
    expect((await receive(id)).got).toEqual([])
  })

  it('leaves no half of a key at the end of a cut quote', () => {
    const cut = quoteCode({
      path: 'a.min.js',
      start: 1,
      end: 1,
      code: `${'x '.repeat(QUOTE_CHARS / 2 - 10)}${key} end`
    })
    expect(cut).not.toContain('ghp_')
    expect(cut).toContain('only the beginning is quoted')
  })
})
