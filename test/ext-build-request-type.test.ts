/*
 * Tests of extBuildStart, called through the IPC dispatcher: a request that is not an object with a text wish is refused
 * with "Opisz, czego potrzebujesz.", and a name that is not a text with the message for a wrong name, before any folder is
 * made or agent started. Before, a list name such as ["ab"] passed the name pattern, because the pattern test turns it
 * into the text "ab", and then failed in the folder path.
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

registerIpc('file:///app/index.html')
const invoke = (method: string, args: unknown[]) =>
  ((globalThis as Record<string, unknown>).testInvoke as (e: unknown, m: string, a: unknown[]) => Promise<unknown>)(
    { senderFrame: { url: 'file:///app/index.html' } },
    method,
    args
  )

const NAME = 'Nazwa: od 2 do 50 małych liter, cyfr lub myślników, zaczyna się literą.'

describe('extBuildStart request', () => {
  it('refuses a request that is not an object with a text wish', async () => {
    await Promise.all(
      [null, undefined, 5, ['x'], { name: 'ab' }, { wish: 5, name: 'ab' }].map((request) =>
        expect(invoke('extBuildStart', [request])).rejects.toThrow('Opisz, czego potrzebujesz.')
      )
    )
  })

  it('refuses a name that is not a text', async () => {
    await Promise.all(
      [['ab'], 5, null].map((name) =>
        expect(invoke('extBuildStart', [{ wish: 'A clock', name, agent: 'claude' }])).rejects.toThrow(NAME)
      )
    )
  })
})
