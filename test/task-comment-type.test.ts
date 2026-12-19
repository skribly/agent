/*
 * Tests of the text of taskComment and ghIssueComment, called through the IPC dispatcher: a comment that is not a text,
 * such as a number or a list, is refused with "Komentarz jest pusty.", the same message as for an empty comment, instead
 * of "markdown.trim is not a function" or "body.trim is not a function". Nothing is sent.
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

describe('comment text type', () => {
  it('refuses a task comment that is not a text', async () => {
    await expect(invoke('taskComment', ['t', 'k', 5])).rejects.toThrow('Komentarz jest pusty.')
    await expect(invoke('taskComment', ['t', 'k', ['x']])).rejects.toThrow('Komentarz jest pusty.')
  })

  it('refuses an issue comment that is not a text', async () => {
    await expect(invoke('ghIssueComment', ['p', 1, 5])).rejects.toThrow('Komentarz jest pusty.')
  })

  it('still refuses an empty text comment', async () => {
    await expect(invoke('taskComment', ['t', 'k', '  '])).rejects.toThrow('Komentarz jest pusty.')
  })
})
