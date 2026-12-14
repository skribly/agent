/*
 * Lists the windows open on the desktop and saves a snapshot of one as an attachment of the draft.
 *
 * The window list comes from Electron's desktopCapturer (ADR 0006, step 1): each source carries a thumbnail,
 * and thumbnail.toPNG() is the image. The list asks for small thumbnails, so it stays light with many windows;
 * the snapshot asks again with a large thumbnail size and picks the same window id. On macOS the system asks
 * for the Screen Recording permission on the first capture, and a refused permission is reported in plain words
 * instead of an empty list. The image is written to the attachments folder of the app's data folder, like a
 * pasted image, and leaves this computer only when the person sends the draft. Step 2 reads the on-screen text
 * of the snapshot with the system's text recognition (window-text.ts) and writes it next to the image as a
 * text file, which is attached to the draft too; when no engine is there, only the image is attached.
 * Electron is passed in, so tests use a fake capturer.
 */
import fs from 'node:fs'
import { writeFresh } from './task-files'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { WindowCapture, WindowCaptureList, WindowCaptureSaved } from '@shared/types'
import { readWindowText, type TextDeps } from './window-text'

export const LIST_THUMBNAIL = { width: 320, height: 200 }
export const SNAPSHOT_SIZE = { width: 2560, height: 1600 }

export interface CaptureImage {
  isEmpty(): boolean
  toPNG(): Buffer
}

export interface CaptureSource {
  id: string
  name: string
  thumbnail: CaptureImage
}

export interface WindowCapturer {
  getSources(options: {
    types: Array<'window'>
    thumbnailSize: { width: number; height: number }
    fetchWindowIcons?: boolean
  }): Promise<CaptureSource[]>
}

export interface CaptureDeps {
  capturer: WindowCapturer
  screenAccess?: () => string
  platform: NodeJS.Platform
  attachmentsDir: () => string
  translate?: (text: string) => string
  text?: Omit<TextDeps, 'platform' | 'translate'>
}

const REFUSED =
  'Brak zgody na nagrywanie ekranu. Na macOS włącz ją dla Skribly w Ustawieniach systemowych, w sekcji Prywatność i ochrona, Nagrywanie ekranu.'
const FAILED = 'Nie udało się odczytać listy okien.'
const GONE = 'Tego okna już nie ma. Odśwież listę okien.'

export async function listWindows(deps: CaptureDeps): Promise<WindowCaptureList> {
  const t = deps.translate ?? ((text: string) => text)
  if (deps.platform === 'darwin' && deps.screenAccess) {
    const status = deps.screenAccess()
    if (status === 'denied' || status === 'restricted') return { status: 'denied', message: t(REFUSED) }
  }
  let sources: CaptureSource[]
  try {
    sources = await deps.capturer.getSources({ types: ['window'], thumbnailSize: LIST_THUMBNAIL })
  } catch {
    return { status: 'failed', message: t(FAILED) }
  }
  const windows: WindowCapture[] = sources
    .filter((source) => source.id.startsWith('window:'))
    .map((source) => ({
      id: source.id,
      name: source.name,
      thumbnail: source.thumbnail.isEmpty()
        ? ''
        : `data:image/png;base64,${source.thumbnail.toPNG().toString('base64')}`
    }))
  return { status: 'ok', windows }
}

export function windowFileName(name: string): string {
  const clean = name
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `okno-${clean || 'window'}.png`
}

export async function captureWindow(deps: CaptureDeps, id: string): Promise<WindowCaptureSaved> {
  const t = deps.translate ?? ((text: string) => text)
  if (typeof id !== 'string' || !id.startsWith('window:')) throw new Error(t(GONE))
  let sources: CaptureSource[]
  try {
    sources = await deps.capturer.getSources({ types: ['window'], thumbnailSize: SNAPSHOT_SIZE })
  } catch {
    throw new Error(t(FAILED))
  }
  const source = sources.find((item) => item.id === id)
  if (!source || source.thumbnail.isEmpty()) throw new Error(t(GONE))
  const dir = deps.attachmentsDir()
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${randomUUID().slice(0, 8)}-${windowFileName(source.name)}`)
  writeFresh(file, source.thumbnail.toPNG())
  if (!deps.text) return { files: [file] }
  const read = await readWindowText({ ...deps.text, platform: deps.platform, translate: deps.translate }, file)
  if (read.status !== 'ok') return { files: [file], text: read.status, message: read.message }
  const textFile = file.replace(/\.png$/, '') + '.txt'
  writeFresh(textFile, `${read.text}\n`)
  return { files: [file, textFile], text: 'ok' }
}
