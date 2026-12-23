/*
 * Tests of ghPrMergeStack, ghPrRebaseStack and ghPrReview, called through the IPC dispatcher: a list of pull request
 * numbers that is not a list is refused with "Niepoprawny numer pull requesta." instead of "numbers.forEach is not a
 * function" or "Cannot read properties of null (reading 'length')", and a review body that is not a text counts as no body
 * instead of failing with "body?.trim is not a function". The checks run before any project or program is used.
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

const reason = async (body: unknown) => {
  try {
    await invoke('ghPrReview', ['no-such-project', 1, 'comment', body])
    return ''
  } catch (e) {
    return (e as Error).message
  }
}

describe('pull request stack numbers', () => {
  it('refuses numbers that are not a list', async () => {
    const message = 'Niepoprawny numer pull requesta.'
    await expect(invoke('ghPrRebaseStack', ['p', 5])).rejects.toThrow(message)
    await expect(invoke('ghPrRebaseStack', ['p', null])).rejects.toThrow(message)
    await expect(invoke('ghPrRebaseStack', ['p', { length: 1 }])).rejects.toThrow(message)
    await expect(invoke('ghPrMergeStack', ['p', null, 'squash', 'main'])).rejects.toThrow(message)
    await expect(invoke('ghPrMergeStack', ['p', 5, 'squash', 'main'])).rejects.toThrow(message)
    await expect(invoke('ghPrMergeStack', ['p', 'abc', 'squash', 'main'])).rejects.toThrow(message)
  })

  it('does not fail on the type of a review body', async () => {
    expect(await reason(5)).not.toContain('trim is not a function')
    expect(await reason(['x'])).not.toContain('trim is not a function')
  })
})
