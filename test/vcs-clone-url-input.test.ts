/*
 * Tests of vcsCloneUrl, called through the IPC dispatcher: options that are not an object with a text link and folder, or
 * with a branch that is not a text, are refused with "Niepoprawne dane klonowania." before the last chosen folder is
 * remembered and before anything is cloned, instead of a destructuring error or Node.js path errors. A text link with a
 * folder that does not exist still reaches the clone service and gets its own message.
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

const URL = 'https://github.com/example/repo'

describe('vcsCloneUrl options', () => {
  it('refuses options without a text link and folder, or with a branch that is not a text', async () => {
    const before = readJson('vcs-clone', {})
    await Promise.all(
      [
        null,
        undefined,
        5,
        ['x'],
        { url: URL },
        { url: 5, parentDir: '/tmp' },
        { url: URL, parentDir: ['/tmp'] },
        { url: URL, parentDir: '/tmp', branch: 5 }
      ].map((opts) => expect(invoke('vcsCloneUrl', [opts])).rejects.toThrow('Niepoprawne dane klonowania.'))
    )
    expect(readJson('vcs-clone', {})).toEqual(before)
  })

  it('lets text options through to the clone service', async () => {
    await expect(
      invoke('vcsCloneUrl', [{ url: URL, parentDir: '/nonexistent-skribly-test-folder', branch: null }])
    ).rejects.toThrow('Wybrany folder nie istnieje.')
  })
})
