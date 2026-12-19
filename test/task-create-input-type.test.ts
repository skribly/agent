/*
 * Tests of taskCreate, called through the IPC dispatcher: input that is not an object is refused with
 * "Podaj tytuł zadania.", and a title that is not a text with the same message, instead of destructuring errors or
 * "input.title.trim is not a function". The tracker is looked up only after these checks, so no tracker is contacted.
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

describe('taskCreate input', () => {
  it('refuses input that is not an object and a title that is not a text', async () => {
    await expect(invoke('taskCreate', [null])).rejects.toThrow('Podaj tytuł zadania.')
    await expect(invoke('taskCreate', [undefined])).rejects.toThrow('Podaj tytuł zadania.')
    await expect(invoke('taskCreate', [{ trackerId: 'x', title: 5, project: 'p' }])).rejects.toThrow(
      'Podaj tytuł zadania.'
    )
    await expect(invoke('taskCreate', [{ trackerId: 'x', title: ['a'], project: 'p' }])).rejects.toThrow(
      'Podaj tytuł zadania.'
    )
  })

  it('keeps the existing checks for an empty title and a missing project', async () => {
    await expect(invoke('taskCreate', [{ trackerId: 'x', title: '  ', project: 'p' }])).rejects.toThrow(
      'Podaj tytuł zadania.'
    )
    await expect(invoke('taskCreate', [{ trackerId: 'x', title: 'T' }])).rejects.toThrow(
      'Wybierz projekt, repozytorium albo zespół.'
    )
  })
})
