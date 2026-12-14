/*
 * Tests of taskCommentShots, called through the IPC dispatcher: options that are not an object with a text comment are
 * refused with "Komentarz jest pusty.", and screenshots that are not a list of texts with "Niepoprawna lista zrzutów
 * ekranu.", before any tracker is contacted. Before, a single screenshot name given as a text was split into its
 * characters.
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

const base = { trackerId: 't1', projectId: 'p1', key: 'ABC-1' }

describe('taskCommentShots options', () => {
  it('refuses options without a text comment', async () => {
    await Promise.all(
      [null, 5, ['x'], { ...base, shots: [] }, { ...base, markdown: 5, shots: [] }].map((opts) =>
        expect(invoke('taskCommentShots', [opts])).rejects.toThrow('Komentarz jest pusty.')
      )
    )
  })

  it('refuses screenshots that are not a list of texts', async () => {
    await Promise.all(
      ['shot.png', 5, null, [5], { a: 1 }].map((shots) =>
        expect(invoke('taskCommentShots', [{ ...base, markdown: 'Done', shots }])).rejects.toThrow(
          'Niepoprawna lista zrzutów ekranu.'
        )
      )
    )
  })
})
