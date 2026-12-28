/*
 * Dragging a file of a project out of the app: only a file inside the project folder starts a drag, also when a link
 * leads out of it, and an error of the system drag never reaches the main process as an unhandled rejection.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { WebContents } from 'electron'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ root: '', empty: false }))
vi.mock('electron', () => ({ app: { getFileIcon: async () => ({ isEmpty: () => state.empty }) } }))
vi.mock('../src/main/services/projects', () => ({ getProject: () => ({ path: state.root }) }))

const { startFileDrag } = await import('../src/main/services/drag-out')

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-drag-')))
state.root = path.join(base, 'project')
fs.mkdirSync(path.join(state.root, 'folder'), { recursive: true })
fs.writeFileSync(path.join(state.root, 'a.txt'), 'a')
fs.writeFileSync(path.join(base, 'secret.txt'), 'secret')
fs.symlinkSync(path.join(base, 'secret.txt'), path.join(state.root, 'link.txt'))

const startDrag = vi.fn<(item: { file: string }) => void>()
const sender = { isDestroyed: () => false, startDrag } as unknown as WebContents

beforeEach(() => {
  startDrag.mockReset()
  state.empty = false
})
afterAll(() => fs.rmSync(base, { recursive: true, force: true }))

describe('drag a file out', () => {
  it('drags a file of the project by its full path', async () => {
    await startFileDrag(sender, 'p', 'a.txt')
    expect(startDrag.mock.calls.map(([item]) => item.file)).toEqual([path.join(state.root, 'a.txt')])
  })

  it.each(['../secret.txt', path.join(base, 'secret.txt'), 'link.txt', 'folder', 'missing.txt', '', 7])(
    'refuses %s',
    async (file) => {
      await startFileDrag(sender, 'p', file)
      expect(startDrag).not.toHaveBeenCalled()
    }
  )

  it('starts nothing without an icon, which the system needs', async () => {
    state.empty = true
    await startFileDrag(sender, 'p', 'a.txt')
    expect(startDrag).not.toHaveBeenCalled()
  })

  it('swallows an error of the system drag', async () => {
    startDrag.mockImplementation(() => {
      throw new Error('no drag')
    })
    await expect(startFileDrag(sender, 'p', 'a.txt')).resolves.toBeUndefined()
  })
})
