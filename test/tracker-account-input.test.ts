/*
 * Tests of trackerSave, called through the IPC dispatcher: an account that is not an object with a known tracker kind, or
 * with a text field or scope of the wrong type, is refused with "Niepoprawne konto trackera." and nothing is written.
 * Before, a list or a number was saved as an account with no kind, and a kind such as "constructor" read the
 * Object.prototype member as its default address. A valid account is still saved, and the test removes it. A
 * Skribly Tracker account saved without an address is the hosted one, tracker.skribly.pl; an address that was typed stays.
 */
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

registerIpc('file:///app/index.html')
const invoke = (method: string, args: unknown[]) =>
  ((globalThis as Record<string, unknown>).testInvoke as (e: unknown, m: string, a: unknown[]) => Promise<unknown>)(
    { senderFrame: { url: 'file:///app/index.html' } },
    method,
    args
  )

describe('trackerSave input', () => {
  it('refuses accounts without a known kind or with fields of the wrong type', async () => {
    const before = readJson('trackers', [])
    const bad: unknown[] = [
      null,
      undefined,
      5,
      ['x'],
      { a: 1 },
      { kind: 'constructor', name: 'X' },
      { kind: 'nobody', name: 'X' },
      { kind: 'github', name: 5 },
      { kind: 'github', name: 'X', url: ['u'] },
      { kind: 'github', name: 'X', scope: 'a/b' },
      { kind: 'github', name: 'X', scope: [5] }
    ]
    await Promise.all(
      bad.map((input) => expect(invoke('trackerSave', [input])).rejects.toThrow('Niepoprawne konto trackera.'))
    )
    expect(readJson('trackers', [])).toEqual(before)
  })

  it('still saves a valid account, including the old kind name', async () => {
    const saved = (await invoke('trackerSave', [{ kind: 'skryba', name: 'Local', url: '', scope: ['a/b'] }])) as {
      id: string
      kind: string
      url: string
    }
    expect(saved).toMatchObject({ kind: 'skribly', url: 'https://tracker.skribly.pl' })
    await invoke('trackerRemove', [saved.id])
    const own = (await invoke('trackerSave', [{ kind: 'skribly', name: 'Own', url: 'http://localhost:8100' }])) as {
      id: string
      url: string
    }
    expect(own.url).toBe('http://localhost:8100')
    await invoke('trackerRemove', [own.id])
  })
})
