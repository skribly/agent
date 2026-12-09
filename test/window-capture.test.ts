/*
 * Window capture, step 1 of ADR 0006: the list of windows with small thumbnails, the snapshot of one window saved
 * into the attachments folder, a refused Screen Recording permission on macOS and a window that closed meanwhile.
 * The capturer is a fake, so no real desktop is read.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  captureWindow,
  listWindows,
  LIST_THUMBNAIL,
  SNAPSHOT_SIZE,
  windowFileName,
  type CaptureDeps,
  type CaptureSource
} from '../src/main/services/window-capture'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'window-capture-'))
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const image = (png: string, empty = false) => ({ isEmpty: () => empty, toPNG: () => Buffer.from(png) })

function fake(sources: CaptureSource[], calls: Array<{ width: number; height: number }> = [], fail = false) {
  return {
    getSources: async (options: { thumbnailSize: { width: number; height: number } }) => {
      calls.push(options.thumbnailSize)
      if (fail) throw new Error('capturer failed')
      return sources
    }
  }
}

const deps = (over: Partial<CaptureDeps> = {}): CaptureDeps => ({
  capturer: fake([]),
  platform: 'linux',
  attachmentsDir: () => path.join(dir, 'attachments'),
  ...over
})

const windows: CaptureSource[] = [
  { id: 'window:11:0', name: 'Ustawienia – Przeglądarka', thumbnail: image('small-1') },
  { id: 'screen:0:0', name: 'Screen 1', thumbnail: image('screen') },
  { id: 'window:12:0', name: '', thumbnail: image('', true) }
]

describe('listWindows', () => {
  it('lists only windows, with a PNG thumbnail, and asks for small thumbnails', async () => {
    const calls: Array<{ width: number; height: number }> = []
    const result = await listWindows(deps({ capturer: fake(windows, calls) }))
    expect(result).toEqual({
      status: 'ok',
      windows: [
        { id: 'window:11:0', name: 'Ustawienia – Przeglądarka', thumbnail: 'data:image/png;base64,c21hbGwtMQ==' },
        { id: 'window:12:0', name: '', thumbnail: '' }
      ]
    })
    expect(calls).toEqual([LIST_THUMBNAIL])
  })

  it('reports a refused Screen Recording permission on macOS without calling the capturer', async () => {
    const calls: Array<{ width: number; height: number }> = []
    const result = await listWindows(
      deps({ capturer: fake(windows, calls), platform: 'darwin', screenAccess: () => 'denied' })
    )
    expect(result.status).toBe('denied')
    expect(calls).toEqual([])
  })

  it('does not treat the macOS status as a refusal on other systems', async () => {
    const result = await listWindows(deps({ capturer: fake(windows), platform: 'linux', screenAccess: () => 'denied' }))
    expect(result.status).toBe('ok')
  })

  it('reports a failed capturer in plain words', async () => {
    const result = await listWindows(deps({ capturer: fake(windows, [], true) }))
    expect(result).toEqual({ status: 'failed', message: 'Nie udało się odczytać listy okien.' })
  })
})

describe('captureWindow', () => {
  it('saves a large snapshot of the chosen window into the attachments folder', async () => {
    const calls: Array<{ width: number; height: number }> = []
    const big = windows.map((w) => ({ ...w, thumbnail: image(`big-${w.id}`) }))
    const saved = await captureWindow(deps({ capturer: fake(big, calls) }), 'window:11:0')
    const [file] = saved.files
    expect(saved).toEqual({ files: [file] })
    expect(calls).toEqual([SNAPSHOT_SIZE])
    expect(path.dirname(file)).toBe(path.join(dir, 'attachments'))
    expect(path.basename(file)).toMatch(/^[0-9a-f]{8}-okno-Ustawienia-Przeglądarka\.png$/)
    expect(fs.readFileSync(file, 'utf8')).toBe('big-window:11:0')
  })

  it('says when the window closed meanwhile', async () => {
    await expect(captureWindow(deps({ capturer: fake(windows) }), 'window:99:0')).rejects.toThrow(
      'Tego okna już nie ma.'
    )
    await expect(captureWindow(deps({ capturer: fake(windows) }), 'window:12:0')).rejects.toThrow(
      'Tego okna już nie ma.'
    )
    await expect(captureWindow(deps({ capturer: fake(windows) }), 'screen:0:0')).rejects.toThrow(
      'Tego okna już nie ma.'
    )
  })

  it('names the file after the window, safely', () => {
    expect(windowFileName('../../etc/passwd')).toBe('okno-etc-passwd.png')
    expect(windowFileName('')).toBe('okno-window.png')
  })
})
