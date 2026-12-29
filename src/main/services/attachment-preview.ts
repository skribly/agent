/*
 * Reads one attached file for its preview in the window, read only. The path comes from a chip, so it can lead anywhere
 * on the disk; a folder, a device or a file that is gone gives "missing" and nothing is ever run or unpacked. An image
 * is sent as a data URL. A sound is sent as a file: address, which the Content-Security-Policy allows the page of the
 * built app to play, so a long recording is not read into memory. Of an archive only the list of files is read; one
 * that is damaged or names more files than it holds has no preview. Of a long text only the beginning is sent; UTF-16
 * with a byte order mark (a CSV file saved by Excel) is read too.
 */
import fs from 'node:fs'
import path from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'
import {
  ARCHIVE_ENTRIES_SHOWN,
  ATTACHMENT_TEXT_BYTES,
  attachmentKind,
  type ArchiveEntry,
  type AttachmentPreview
} from '@shared/attachment-preview'
import { imageMime, PREVIEW_LIMIT_BYTES } from '@shared/file-preview'
import { checkedPdf } from './files'
import { languageOf } from './git'

function attached(file: unknown): string {
  if (typeof file !== 'string' || !path.isAbsolute(file) || file.includes('\0'))
    throw new Error('Niepoprawna ścieżka pliku.')
  return path.resolve(file)
}

function start(full: string, bytes: number): Buffer {
  const buffer = Buffer.alloc(bytes)
  const fd = fs.openSync(full, 'r')
  try {
    return buffer.subarray(0, fs.readSync(fd, buffer, 0, bytes, 0))
  } finally {
    fs.closeSync(fd)
  }
}

function textOf(bytes: Buffer): string | undefined {
  const mark = bytes.subarray(0, 2).toString('hex')
  if (mark === 'fffe') return new TextDecoder('utf-16le').decode(bytes, { stream: true })
  if (mark === 'feff') return new TextDecoder('utf-16be').decode(bytes, { stream: true })
  return bytes.subarray(0, 8000).includes(0) ? undefined : new StringDecoder('utf8').write(bytes)
}

function archive(full: string): AttachmentPreview {
  const entries: ArchiveEntry[] = []
  let files = 0
  let size = 0
  try {
    unzipSync(fs.readFileSync(full), {
      filter: (entry) => {
        if (entry.name.endsWith('/')) return false
        files++
        size += entry.originalSize
        if (files <= ARCHIVE_ENTRIES_SHOWN) entries.push({ at: files, name: entry.name, size: entry.originalSize })
        return false
      }
    })
  } catch {
    return { kind: 'none' }
  }
  return { kind: 'archive', entries, files, size }
}

export function attachmentPreview(file: unknown): AttachmentPreview {
  const full = attached(file)
  const info = fs.statSync(full, { throwIfNoEntry: false })
  if (!info?.isFile()) return { kind: 'missing' }
  const kind = attachmentKind(full)
  if (kind === 'pdf') return { kind }
  if (kind === 'audio') return { kind, url: pathToFileURL(full).href }
  if (kind === 'image' || kind === 'archive') {
    if (info.size > PREVIEW_LIMIT_BYTES) return { kind: 'tooLarge' }
    if (kind === 'archive') return archive(full)
    return { kind, url: `data:${imageMime(full)};base64,${fs.readFileSync(full).toString('base64')}` }
  }
  const text = textOf(start(full, Math.min(info.size, ATTACHMENT_TEXT_BYTES)))
  if (text === undefined) return { kind: 'none' }
  return { kind, text, language: languageOf(full), cut: info.size > ATTACHMENT_TEXT_BYTES }
}

export const attachmentPdf = (file: unknown): string => checkedPdf(attached(file))
