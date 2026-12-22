/*
 * Tests of ghPrCreate, forgePrAmend and prRefine, called through the IPC dispatcher: a pull request title or body that is
 * not a text, or a draft that is not an object with a text title and body, is refused with "Niepoprawny tekst pull
 * requesta." before any program runs, instead of "title.trim is not a function" or "(body ?? \"\").trim is not a function".
 * A missing title or body is still allowed where it was, because the app then drafts one.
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

const message = 'Niepoprawny tekst pull requesta.'

describe('pull request text arguments', () => {
  it('ghPrCreate refuses a title or body that is not a text', async () => {
    await expect(invoke('ghPrCreate', ['p', ['x'], 'b', false])).rejects.toThrow(message)
    await expect(invoke('ghPrCreate', ['p', 5, 'b', false])).rejects.toThrow(message)
    await expect(invoke('ghPrCreate', ['p', 'T', { a: 1 }, false])).rejects.toThrow(message)
    await expect(invoke('ghPrCreate', ['p', 'T', 5, false])).rejects.toThrow(message)
  })

  it('forgePrAmend refuses a text that is not an object with a title and body', async () => {
    await expect(invoke('forgePrAmend', ['p', null])).rejects.toThrow(message)
    await expect(invoke('forgePrAmend', ['p', 'x'])).rejects.toThrow(message)
    await expect(invoke('forgePrAmend', ['p', { title: 'T' }])).rejects.toThrow(message)
    await expect(invoke('forgePrAmend', ['p', { title: 5, body: 'b' }])).rejects.toThrow(message)
  })

  it('prRefine refuses a draft that is not an object with a title and body', async () => {
    await expect(invoke('prRefine', ['p', 'claude', null])).rejects.toThrow(message)
    await expect(invoke('prRefine', ['p', 'claude', 'x'])).rejects.toThrow(message)
    await expect(invoke('prRefine', ['p', 'claude', { title: 'T' }])).rejects.toThrow(message)
    await expect(invoke('prRefine', ['p', 'claude', { title: ['T'], body: 'b' }])).rejects.toThrow(message)
  })
})
