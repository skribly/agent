/*
 * Tests of text arguments of five handlers, called through the IPC dispatcher with a real project: fileWrite refuses
 * content that is not a text ("Niepoprawna zawartość pliku.") and an empty path ("Niepoprawna ścieżka pliku." instead of an
 * EISDIR error that names the project folder), cursorRuleRemove and cursorRuleSave refuse a file or options that are
 * not valid instead of Node.js type errors, docsAsset gives nothing for a link that is not a text, and projectAdd refuses
 * a folder that is not a text with "To nie jest katalog.".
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
let dir = ''
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'file-text-'))
  projectId = (await addProject(dir)).id
})

describe('fileWrite', () => {
  it('refuses content that is not a text and an empty path', async () => {
    await expect(invoke('fileWrite', [projectId, 'a.txt', 5])).rejects.toThrow('Niepoprawna zawartość pliku.')
    await expect(invoke('fileWrite', [projectId, 'a.txt', null])).rejects.toThrow('Niepoprawna zawartość pliku.')
    await expect(invoke('fileWrite', [projectId, 'a.txt', ['x']])).rejects.toThrow('Niepoprawna zawartość pliku.')
    await expect(invoke('fileWrite', [projectId, '', 'x'])).rejects.toThrow('Niepoprawna ścieżka pliku.')
    await expect(invoke('fileWrite', [projectId, '  ', 'x'])).rejects.toThrow('Niepoprawna ścieżka pliku.')
    expect(fs.existsSync(path.join(dir, 'a.txt'))).toBe(false)
  })

  it('still writes a text', async () => {
    await invoke('fileWrite', [projectId, 'b.txt', 'hi'])
    expect(fs.readFileSync(path.join(dir, 'b.txt'), 'utf8')).toBe('hi')
  })
})

describe('cursor rules', () => {
  it('refuse a file that is not a text and options that are not an object', async () => {
    await expect(invoke('cursorRuleRemove', [projectId, ['x']])).rejects.toThrow('Reguła musi leżeć')
    await expect(invoke('cursorRuleRemove', [projectId, 5])).rejects.toThrow('Reguła musi leżeć')
    await expect(invoke('cursorRuleSave', [projectId, null])).rejects.toThrow('Podaj nazwę reguły')
    await expect(invoke('cursorRuleSave', [projectId, 5])).rejects.toThrow('Podaj nazwę reguły')
    await expect(invoke('cursorRuleSave', [projectId, { body: 'x' }])).rejects.toThrow('Podaj nazwę reguły')
    await expect(invoke('cursorRuleSave', [projectId, { name: ['x'] }])).rejects.toThrow('Podaj nazwę reguły')
  })
})

describe('docsAsset and projectAdd', () => {
  it('gives nothing for a link that is not a text', async () => {
    await expect(invoke('docsAsset', [projectId, 5, 'a.png'])).resolves.toBeNull()
    await expect(invoke('docsAsset', [projectId, 'README.md', ['a.png']])).resolves.toBeNull()
    await expect(invoke('docsAsset', [projectId, null, null])).resolves.toBeNull()
  })

  it('refuses a project folder that is not a text', async () => {
    await expect(invoke('projectAdd', [['x']])).rejects.toThrow('To nie jest katalog.')
    await expect(invoke('projectAdd', [5])).rejects.toThrow('To nie jest katalog.')
    await expect(invoke('projectAdd', [{ a: 1 }])).rejects.toThrow('To nie jest katalog.')
  })
})
