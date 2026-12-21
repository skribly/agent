/*
 * Tests of layoutSet, chatsSet, sessionPark, searchText, vcsConnect and opencodeProvider, called through the IPC
 * dispatcher: a layout that is not an object, a list of chats that is not a list, a park patch that is not an object, an
 * account that is not an object with known kind and text fields, and a provider action or models that are not valid are
 * refused with the message of the feature instead of a Node.js or type error, and nothing wrong is saved. Search options
 * that are not an object are ignored.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => {
  const base = await import('./helpers/electron')
  return {
    ...base,
    ipcMain: {
      handle: (_name: string, fn: unknown) => {
        ;(globalThis as Record<string, unknown>).testInvoke = fn
      },
      on: () => undefined
    }
  }
})
vi.mock('electron-updater', () => ({
  default: { autoUpdater: { on: () => undefined } },
  autoUpdater: { on: () => undefined }
}))
const { registerIpc } = await import('../src/main/ipc')
const { readJson } = await import('../src/main/store')
const { validateProvider } = await import('../src/shared/opencode-provider')

registerIpc('file:///app/index.html')
const invoke = (method: string, args: unknown[]) =>
  ((globalThis as Record<string, unknown>).testInvoke as (e: unknown, m: string, a: unknown[]) => Promise<unknown>)(
    { senderFrame: { url: 'file:///app/index.html' } },
    method,
    args
  )

describe('layoutSet and chatsSet', () => {
  it('refuse a value of the wrong kind and keep what is saved', async () => {
    await invoke('layoutSet', [{ tabs: [], active: 'a', workspace: 'w' }])
    await invoke('chatsSet', [[{ id: 'one' }]])
    const bad = [undefined, null, 'text', 7, []]
    const layouts = await Promise.all(bad.map((v) => invoke('layoutSet', [v]).catch((e: Error) => e.message)))
    expect(layouts).toEqual(Array.from({ length: bad.length }, () => 'Niepoprawny układ okna.'))
    const chats = await Promise.all(
      [undefined, null, 'text', 7, {}].map((v) => invoke('chatsSet', [v]).catch((e: Error) => e.message))
    )
    expect(chats).toEqual(Array.from({ length: 5 }, () => 'Niepoprawna lista czatów.'))
    expect(readJson('layout', null)).toMatchObject({ active: 'a' })
    expect(readJson<unknown[]>('chats', [])).toEqual([{ id: 'one' }])
  })
})

describe('sessionPark', () => {
  it('refuses an id that is not a text and a patch that is not an object', async () => {
    const results = await Promise.all(
      [
        ['s1', null],
        ['s1', 'pin'],
        ['s1', [true]],
        [7, { pinned: true }],
        ['', { pinned: true }]
      ].map((args) => invoke('sessionPark', args).catch((e: Error) => e.message))
    )
    expect(results).toEqual(Array.from({ length: 5 }, () => 'Niepoprawne dane sesji.'))
    expect(await invoke('sessionPark', ['s1', { pinned: true }])).toMatchObject({ s1: { pinned: true } })
  })
})

describe('searchText options', () => {
  it('ignores options that are not an object', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-layout-input-'))
    fs.writeFileSync(path.join(dir, 'a.txt'), 'needle\n')
    const project = (await invoke('projectAdd', [dir])) as { id: string }
    const results = await Promise.all(
      [null, 'x', 7, []].map((o) => invoke('searchText', [project.id, 'needle', o]) as Promise<unknown[]>)
    )
    expect(results.map((r) => r.length)).toEqual([1, 1, 1, 1])
    await invoke('projectRemove', [project.id])
    fs.rmSync(dir, { recursive: true, force: true })
  })
})

describe('vcsConnect', () => {
  it('refuses an account that is not an object, with an unknown kind or source, or with fields that are not texts', async () => {
    const bad: unknown[] = [
      null,
      'github',
      [],
      {},
      { kind: 'constructor' },
      { kind: 'github', url: 7 },
      { kind: 'github', token: 7 },
      { kind: 'github', username: {} },
      { kind: 'github', source: 'evil' }
    ]
    const results = await Promise.all(bad.map((v) => invoke('vcsConnect', [v]).catch((e: Error) => e.message)))
    expect(results).toEqual(Array.from({ length: bad.length }, () => 'Niepoprawne dane konta.'))
  })
})

describe('opencodeProvider', () => {
  it('refuses an action that is unknown and input that is not an object', async () => {
    const results = await Promise.all(
      [
        ['evil', {}],
        ['apply', null],
        ['preview', 'text'],
        ['remove', []]
      ].map((args) => invoke('opencodeProvider', args).catch((e: Error) => e.message))
    )
    expect(results).toEqual(Array.from({ length: 4 }, () => 'Niepoprawne dane dostawcy.'))
  })

  it('refuses models that are neither a text nor a list of texts', () => {
    const input = { id: 'abc', name: 'A', baseUrl: 'https://api.example.com/v1', apiKeyEnv: '' }
    for (const models of [{}, 7, [1], [{}]])
      expect(() => validateProvider({ ...input, models } as never)).toThrow('Niepoprawne dane dostawcy.')
    expect(validateProvider({ ...input, models: 'a, b' } as never).models).toEqual(['a', 'b'])
  })
})
