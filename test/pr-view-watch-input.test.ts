/*
 * Tests of the pull request views and watch handlers, called through the IPC dispatcher. A view draft that is not an
 * object with a text name is refused with "Nazwa widoku jest wymagana.", and a project id that is not a text with
 * "Brak projektu.", instead of "Cannot read properties of undefined (reading 'trim')". A project id that names an
 * Object.prototype member, such as "constructor", reads as a project with no saved views. prWatchStart refuses options
 * whose ref is not a text with the message for a wrong pull request number.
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

describe('pull request views', () => {
  it('refuses a draft that is not an object with a text name', async () => {
    await Promise.all(
      [null, undefined, 5, ['x'], { name: 5 }].map((draft) =>
        expect(invoke('prViewSave', ['p1', draft])).rejects.toThrow('Nazwa widoku jest wymagana.')
      )
    )
  })

  it('refuses a project id that is not a text when saving, selecting or deleting', async () => {
    await expect(invoke('prViewSave', [5, { name: 'Mine' }])).rejects.toThrow('Brak projektu.')
    await expect(invoke('prViewSelect', [null, 'open'])).rejects.toThrow('Brak projektu.')
    await expect(invoke('prViewDelete', [['p'], 'view-1'])).rejects.toThrow('Brak projektu.')
  })

  it('reads a project named like an Object.prototype member as one with no saved views', async () => {
    const views = (await invoke('prViews', ['toString'])) as { selected: string; views: unknown[] }
    expect(views.selected).toBe('open')
    const saved = (await invoke('prViewSave', ['valueOf', { name: 'Mine' }])) as {
      selected: string
      views: Array<{ id: string; name: string }>
    }
    expect(saved.views.find((v) => v.id === saved.selected)?.name).toBe('Mine')
    await invoke('prViewDelete', ['valueOf', saved.selected])
  })
})

describe('pull request watch', () => {
  it('refuses options whose ref is not a text', async () => {
    await Promise.all(
      [null, 5, ['1'], { projectId: 'p', ref: 12 }].map((opts) =>
        expect(invoke('prWatchStart', [opts])).rejects.toThrow('Niepoprawny numer albo odnośnik pull requesta.')
      )
    )
  })
})
