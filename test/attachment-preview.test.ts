/*
 * Tests of the preview of an attached file: what each kind of file gives, the limits, files that are gone or are no
 * plain file, a damaged archive, and the lines that name the files under a sent message.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { strToU8, zipSync } from 'fflate'
import { afterAll, describe, expect, it, vi } from 'vitest'
import {
  ARCHIVE_ENTRIES_SHOWN,
  ATTACHMENT_TEXT_BYTES,
  attachmentKind,
  messageFiles,
  withFileLines,
  withoutFileLines
} from '../src/shared/attachment-preview'

vi.mock('electron', async () => import('./helpers/electron'))
const { attachmentPdf, attachmentPreview } = await import('../src/main/services/attachment-preview')

const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-attachment-'))
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const file = (name: string, content: string | Uint8Array): string => {
  const full = path.join(dir, name)
  fs.writeFileSync(full, content)
  return full
}

describe('attachmentKind', () => {
  it('follows the extension, whatever its case and the separator of the path', () => {
    const kinds = {
      'C:\\shots\\a.PNG': 'image',
      '/x/a.pdf': 'pdf',
      '/x/a.Mp3': 'audio',
      '/x/a.zip': 'archive',
      '/x/README.md': 'markdown',
      '/x/a.csv': 'table',
      '/x/a.tsv': 'table',
      '/x/a.json': 'code',
      '/x.zip/Makefile': 'code'
    }
    expect(Object.fromEntries(Object.keys(kinds).map((name) => [name, attachmentKind(name)]))).toEqual(kinds)
  })
})

describe('attachmentPreview', () => {
  it('gives the text of a text file with its language', () => {
    const json = file('data.json', '{"a": 1}')
    expect(attachmentPreview(json)).toEqual({ kind: 'code', text: '{"a": 1}', language: 'json', cut: false })
    expect(attachmentPreview(file('notes.md', '# Hi'))).toMatchObject({ kind: 'markdown', text: '# Hi' })
    expect(attachmentPreview(file('t.csv', 'a,b'))).toMatchObject({ kind: 'table', text: 'a,b' })
  })

  it('gives the beginning of a long text without half of a letter at the end', () => {
    const preview = attachmentPreview(file('long.log', `a${'ż'.repeat(ATTACHMENT_TEXT_BYTES)}`))
    if (preview.kind !== 'code') throw new Error(preview.kind)
    expect(preview.cut).toBe(true)
    expect(preview.text).toHaveLength(ATTACHMENT_TEXT_BYTES / 2)
    expect(preview.text.endsWith('ż')).toBe(true)
  })

  it('reads UTF-16 with a byte order mark and says that a binary file has no preview', () => {
    const excel = file('excel.csv', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('a;ż', 'utf16le')]))
    expect(attachmentPreview(excel)).toMatchObject({ kind: 'table', text: 'a;ż' })
    expect(attachmentPreview(file('app.bin', new Uint8Array([1, 0, 2])))).toEqual({ kind: 'none' })
  })

  it('gives an image as a data URL and a sound as an address of the file', () => {
    expect(attachmentPreview(file('a.png', 'png'))).toEqual({
      kind: 'image',
      url: `data:image/png;base64,${Buffer.from('png').toString('base64')}`
    })
    const sound = file('a b#1.wav', 'wav')
    expect(attachmentPreview(sound)).toEqual({ kind: 'audio', url: pathToFileURL(sound).href })
  })

  it('lists the files of an archive without unpacking it', () => {
    const zip = zipSync({ 'docs/': new Uint8Array(), 'docs/a.txt': strToU8('hello'), 'b.json': strToU8('{}') })
    expect(attachmentPreview(file('a.zip', zip))).toEqual({
      kind: 'archive',
      files: 2,
      size: 7,
      entries: [
        { at: 1, name: 'docs/a.txt', size: 5 },
        { at: 2, name: 'b.json', size: 2 }
      ]
    })
    expect(fs.existsSync(path.join(dir, 'docs'))).toBe(false)
  })

  it('shows the first files of a large archive and counts all of them', () => {
    const many = Object.fromEntries(
      Array.from({ length: ARCHIVE_ENTRIES_SHOWN + 5 }, (_, i) => [`${i}.txt`, strToU8('x')])
    )
    const preview = attachmentPreview(file('many.zip', zipSync(many, { level: 0 })))
    if (preview.kind !== 'archive') throw new Error(preview.kind)
    expect(preview.entries).toHaveLength(ARCHIVE_ENTRIES_SHOWN)
    expect(preview.files).toBe(ARCHIVE_ENTRIES_SHOWN + 5)
  })

  it('shows no list of a damaged archive or of one that names more files than it holds', () => {
    const lying = zipSync({ 'a.txt': strToU8('x') })
    lying.set([0xfe, 0xff], lying.length - 22 + 8)
    expect(attachmentPreview(file('lying.zip', lying))).toEqual({ kind: 'none' })
    expect(attachmentPreview(file('broken.zip', 'not a zip'))).toEqual({ kind: 'none' })
  })

  it('says when the file is gone or is a folder, and refuses a path that is not whole', () => {
    expect(attachmentPreview(path.join(dir, 'gone.txt'))).toEqual({ kind: 'missing' })
    expect(attachmentPreview(dir)).toEqual({ kind: 'missing' })
    expect(() => attachmentPreview('notes.md')).toThrow('Niepoprawna ścieżka pliku.')
    expect(() => attachmentPreview(5)).toThrow('Niepoprawna ścieżka pliku.')
  })

  it('opens only a real PDF in the system reader', () => {
    const pdf = file('a.pdf', '%PDF-1.7\n')
    expect(attachmentPreview(pdf)).toEqual({ kind: 'pdf' })
    expect(attachmentPdf(pdf)).toBe(pdf)
    expect(() => attachmentPdf(file('fake.pdf', '#!/bin/sh'))).toThrow('Ten plik nie jest dokumentem PDF.')
    expect(() => attachmentPdf(file('run.sh', '%PDF-1.7'))).toThrow('Ten plik nie jest dokumentem PDF.')
  })
})

describe('the file lines of a sent message', () => {
  it('are taken off for the chips and leave the rest of the text alone', () => {
    const files = ['/x/a.txt', 'C:\\y\\b.png']
    const text = withFileLines('look at 📎 this', files)
    expect(text).toBe('look at 📎 this\n\n📎 a.txt\n📎 b.png')
    expect(withoutFileLines(text, files)).toBe('look at 📎 this')
    expect(withoutFileLines(withFileLines('', files), files)).toBe('')
    expect(withoutFileLines('changed later', files)).toBe('changed later')
    expect(withFileLines('plain', [])).toBe('plain')
    expect(withoutFileLines('plain', [])).toBe('plain')
  })

  it('come from a saved list that holds only paths', () => {
    expect(messageFiles(['/a', '', 3, null, '/b'])).toEqual(['/a', '/b'])
    expect(messageFiles('x')).toEqual([])
  })
})
