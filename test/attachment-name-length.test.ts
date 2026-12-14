/*
 * An attachment is saved under its own file name, with an 8-character prefix. A name longer than the file system allows
 * (255 bytes on most systems) made the save fail with ENAMETOOLONG, so a long name is shortened and keeps its extension.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())
vi.mock('electron-updater', () => ({
  default: { autoUpdater: { on: () => undefined, setFeedURL: () => undefined, checkForUpdates: async () => undefined } }
}))
vi.mock('electron', async () => {
  const stub = await import('./helpers/electron')
  return {
    ...stub,
    default: { ...stub, app: { ...stub.app, getVersion: () => '0.0.0-test' } },
    app: { ...stub.app, getVersion: () => '0.0.0-test' },
    ipcMain: {
      handle: (channel: string, fn: (...args: unknown[]) => unknown) => handlers.set(channel, fn),
      on: () => undefined
    }
  }
})

const dirs: string[] = []
afterEach(() => {
  dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true }))
  delete process.env.SKRIBLY_DATA_DIR
})

async function save(name: string): Promise<string> {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-attach-'))
  dirs.push(data)
  process.env.SKRIBLY_DATA_DIR = data
  const { registerIpc } = await import('../src/main/ipc')
  registerIpc('app://skribly')
  const invoke = handlers.get('skribly:invoke')
  return (await invoke?.({ senderFrame: { url: 'app://skribly/' } }, 'attachmentSave', [
    name,
    Buffer.from('note').toString('base64')
  ])) as string
}

describe('saving an attachment', () => {
  it('keeps a short name as it is', async () => {
    const file = await save('meeting notes.txt')
    expect(path.basename(file)).toMatch(/^[0-9a-f]{8}-meeting-notes\.txt$/)
    expect(fs.readFileSync(file, 'utf8')).toBe('note')
  })

  it('saves a file whose name is longer than the file system allows', async () => {
    const file = await save(`${'a'.repeat(300)}.png`)
    expect(fs.existsSync(file)).toBe(true)
    expect(Buffer.byteLength(path.basename(file))).toBeLessThanOrEqual(255)
    expect(path.basename(file)).toMatch(/\.png$/)
  })
})
