/*
 * When an IPC call fails with a file system error, the message names the absolute path, which includes the home folder
 * of the user. The renderer shows that message, so the invoke handler replaces the home folder with `~` before the
 * error leaves the main process.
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

async function failingSave(): Promise<string> {
  const home = fs.mkdtempSync(path.join(os.homedir(), '.skribly-ipc-test-'))
  dirs.push(home)
  const data = path.join(home, 'data')
  fs.mkdirSync(data)
  fs.writeFileSync(path.join(data, 'attachments'), 'not a folder')
  process.env.SKRIBLY_DATA_DIR = data
  const { registerIpc } = await import('../src/main/ipc')
  registerIpc('app://skribly')
  const invoke = handlers.get('skribly:invoke')
  try {
    await invoke?.({ senderFrame: { url: 'app://skribly/' } }, 'attachmentSave', [
      'note.txt',
      Buffer.from('note').toString('base64')
    ])
  } catch (error) {
    return (error as Error).message
  }
  throw new Error('the save did not fail')
}

describe('IPC errors', () => {
  it('still say what went wrong', async () => {
    expect(await failingSave()).toMatch(/EEXIST|ENOTDIR/)
  })

  it('do not show the absolute home folder', async () => {
    const message = await failingSave()
    expect(message).not.toContain(os.homedir() + path.sep)
    expect(message).toContain('~/.skribly-ipc-test-')
  })
})
