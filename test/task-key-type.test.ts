/*
 * Tests of the task handlers that read a task folder by its key, called through the IPC dispatcher: a key that is not a
 * text is refused with "Niepoprawny klucz zadania." instead of "key.replace is not a function". The handlers are
 * taskLocalState, taskNotes, taskFiles, taskStageInfo, taskDrafts, taskE2eShots and taskWorktreeRelease. A text key
 * still reads its folder.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'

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
const { addProject } = await import('../src/main/services/projects')

registerIpc('file:///app/index.html')
const invoke = (method: string, args: unknown[]) =>
  ((globalThis as Record<string, unknown>).testInvoke as (e: unknown, m: string, a: unknown[]) => Promise<unknown>)(
    { senderFrame: { url: 'file:///app/index.html' } },
    method,
    args
  )

let projectId = ''
beforeAll(async () => {
  projectId = (await addProject(fs.mkdtempSync(path.join(os.tmpdir(), 'task-key-')))).id
})

const calls: Array<[string, (key: unknown) => unknown[]]> = [
  ['taskLocalState', (key) => [key, projectId]],
  ['taskNotes', (key) => [key, projectId]],
  ['taskFiles', (key) => [key, projectId]],
  ['taskStageInfo', (key) => [key, projectId]],
  ['taskDrafts', (key) => [key, projectId]],
  ['taskE2eShots', (key) => [projectId, key]],
  ['taskWorktreeRelease', (key) => [projectId, key]]
]

describe('task key', () => {
  it.each(calls)('%s refuses a key that is not a text', async (method, args) => {
    await expect(invoke(method, args(['ABC-1']))).rejects.toThrow('Niepoprawny klucz zadania.')
    await expect(invoke(method, args(5))).rejects.toThrow('Niepoprawny klucz zadania.')
    await expect(invoke(method, args(null))).rejects.toThrow('Niepoprawny klucz zadania.')
    await expect(invoke(method, args(undefined))).rejects.toThrow('Niepoprawny klucz zadania.')
  })

  it('still reads the folder of a text key', async () => {
    await expect(invoke('taskLocalState', ['ABC-1', projectId])).resolves.toBeNull()
    await expect(invoke('taskNotes', ['ABC-1', projectId])).resolves.toBeDefined()
  })
})
