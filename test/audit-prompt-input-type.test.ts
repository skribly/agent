/*
 * Tests of auditToPrompt, called through the IPC dispatcher: a report that is not an object with a list of findings is
 * refused with "Niepoprawny raport audytu.", and a list of ids that is not a list means every finding, instead of
 * "Cannot read properties of undefined (reading 'filter')" or "ids.length" failing on a number. A valid report still
 * gives a prompt.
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

const report = {
  kind: 'seo',
  target: 'https://example.test',
  findings: [{ id: 'f1', severity: 'high', title: 'Tytuł', detail: 'Opis' }]
}

describe('auditToPrompt input', () => {
  it('refuses a report that is not an object with a list of findings', async () => {
    await expect(invoke('auditToPrompt', [null, []])).rejects.toThrow('Niepoprawny raport audytu.')
    await expect(invoke('auditToPrompt', [5, []])).rejects.toThrow('Niepoprawny raport audytu.')
    await expect(invoke('auditToPrompt', [['x'], []])).rejects.toThrow('Niepoprawny raport audytu.')
    await expect(invoke('auditToPrompt', [{ kind: 'seo' }, []])).rejects.toThrow('Niepoprawny raport audytu.')
  })

  it('treats ids that are not a list as every finding and keeps a valid call', async () => {
    const all = await invoke('auditToPrompt', [report, []])
    expect(all).toContain('Tytuł')
    await expect(invoke('auditToPrompt', [report, 5])).resolves.toBe(all)
    await expect(invoke('auditToPrompt', [report, undefined])).resolves.toBe(all)
    await expect(invoke('auditToPrompt', [report, ['f1']])).resolves.toBe(all)
  })
})
