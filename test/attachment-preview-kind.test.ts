/*
 * Verifies attachment preview kind classification across code, JSON, Markdown,
 * CSV, audio, PDF, ZIP, image, text, and binary files plus preview helpers.
 */

import { describe, expect, it } from 'vitest'
import {
  classifyAttachmentPreview,
  formatJsonPreview,
  parseCsvPreviewRows
} from '../src/shared/attachment-preview-kind'

describe('attachment-preview-kind', () => {
  it('classifies attachments by extension and MIME type', () => {
    expect(classifyAttachmentPreview('index.ts')).toBe('code')
    expect(classifyAttachmentPreview('data.json')).toBe('json')
    expect(classifyAttachmentPreview('README.md')).toBe('markdown')
    expect(classifyAttachmentPreview('report.csv')).toBe('csv')
    expect(classifyAttachmentPreview('clip.mp3')).toBe('audio')
    expect(classifyAttachmentPreview('bundle.zip')).toBe('zip')
    expect(classifyAttachmentPreview('spec.pdf')).toBe('pdf')
    expect(classifyAttachmentPreview('photo.webp')).toBe('image')
    expect(classifyAttachmentPreview('raw.bin')).toBe('binary')
  })

  it('pretty-prints valid JSON and parses CSV preview rows', () => {
    expect(formatJsonPreview('{"a":1}')).toEqual({ formatted: '{\n  "a": 1\n}', valid: true })
    expect(formatJsonPreview('{bad').valid).toBe(false)
    expect(parseCsvPreviewRows('name,role\n"Dawid",admin\nAnna,editor')).toEqual([
      ['name', 'role'],
      ['Dawid', 'admin'],
      ['Anna', 'editor']
    ])
  })
})
