/*
 * Tests the preview of images and PDF files in the Code view: which names count as an image or a PDF, and that the
 * main process returns a data URL only for such a file inside the project, refuses a path outside it, and says when
 * the file is over the preview limit.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { filePreviewKind, filePreviewOnOpen, imageMime, PREVIEW_LIMIT_BYTES } from '../src/shared/file-preview'
import { pdfToOpen, preview } from '../src/main/services/files'

describe('file preview kinds', () => {
  it('recognises images and PDF files, and nothing else', () => {
    expect(filePreviewKind('docs/logo.PNG')).toBe('image')
    expect(filePreviewKind('a/b.svg')).toBe('image')
    expect(filePreviewKind('manual.pdf')).toBe('pdf')
    expect(filePreviewKind('src/index.ts')).toBeUndefined()
    expect(filePreviewKind('.png')).toBeUndefined()
    expect(imageMime('photo.jpeg')).toBe('image/jpeg')
    expect(imageMime('manual.pdf')).toBeUndefined()
  })

  it('shows the source of an SVG that search or a line link opens', () => {
    expect(filePreviewOnOpen('logo.svg', false)).toBe(true)
    expect(filePreviewOnOpen('logo.svg', false, true)).toBe(false)
    expect(filePreviewOnOpen('logo.svg', true)).toBe(false)
  })
})

describe('file preview reader', () => {
  let base: string
  let project: string

  beforeEach(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'file-preview-'))
    project = path.join(base, 'project')
    fs.mkdirSync(project)
    fs.writeFileSync(path.join(project, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0]))
    fs.writeFileSync(path.join(project, 'readme.md'), '# hi')
    fs.writeFileSync(path.join(base, 'outside.png'), Buffer.from([0x89, 0x50]))
  })

  afterEach(() => {
    fs.rmSync(base, { recursive: true, force: true })
  })

  it('returns a data URL for an image inside the project', () => {
    const result = preview(project, 'logo.png')
    expect(result).toEqual({ url: 'data:image/png;base64,iVBORwA=' })
  })

  it('returns nothing for a text file', () => {
    expect(preview(project, 'readme.md')).toBeNull()
  })

  it('refuses a path outside the project', () => {
    expect(() => preview(project, '../outside.png')).toThrow('Ścieżka poza katalogiem projektu.')
  })

  it('says when the file is over the limit', () => {
    const big = path.join(project, 'big.png')
    fs.writeFileSync(big, Buffer.alloc(PREVIEW_LIMIT_BYTES + 1))
    expect(preview(project, 'big.png')).toEqual({ tooLarge: true })
  })

  it('refuses a link that leaves the project', () => {
    fs.symlinkSync(path.join(base, 'outside.png'), path.join(project, 'link.png'))
    expect(() => preview(project, 'link.png')).toThrow('Ścieżka poza katalogiem projektu.')
  })

  it('hands only a real PDF of the project to the system', () => {
    fs.writeFileSync(path.join(project, 'real.pdf'), '%PDF-1.7\n')
    fs.writeFileSync(path.join(project, 'fake.pdf'), '#!/bin/sh\n')
    fs.writeFileSync(path.join(project, 'run.command'), '%PDF-1.7\n')
    fs.mkdirSync(path.join(project, 'App.pdf'))
    fs.symlinkSync(path.join(project, 'run.command'), path.join(project, 'link.pdf'))
    expect(pdfToOpen(project, 'real.pdf')).toBe(fs.realpathSync(path.join(project, 'real.pdf')))
    for (const name of ['fake.pdf', 'run.command', 'App.pdf', 'link.pdf'])
      expect(() => pdfToOpen(project, name)).toThrow('Ten plik nie jest dokumentem PDF.')
    expect(() => pdfToOpen(project, '../outside.png')).toThrow('Ścieżka poza katalogiem projektu.')
  })
})
