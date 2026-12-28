/*
 * What the preview of an attached file shows, and the lines that name the attached files under a sent message. The kind
 * follows from the extension: an image, a sound, a ZIP archive (its list of files) or a PDF (opened in the system's PDF
 * reader, for the reasons in file-preview.ts); every other file is read as text and shown as Markdown, as a table or as
 * highlighted code, and one that is not text has no preview. A message keeps the paths of its files beside its text, so
 * its chips can open them; the lines with the paperclip stay in the text for the agents, the history and older versions.
 */
import { filePreviewKind } from './file-preview'

export const ATTACHMENT_TEXT_BYTES = 1024 * 1024
export const ARCHIVE_ENTRIES_SHOWN = 1000

export interface ArchiveEntry {
  at: number
  name: string
  size: number
}

export interface ArchivePreview {
  kind: 'archive'
  entries: ArchiveEntry[]
  files: number
  size: number
}

export type AttachmentPreview =
  | { kind: 'image'; url: string }
  | { kind: 'audio'; url: string }
  | { kind: 'pdf' }
  | { kind: 'none' }
  | { kind: 'missing' }
  | { kind: 'tooLarge' }
  | ArchivePreview
  | { kind: 'markdown' | 'table' | 'code'; text: string; language: string; cut: boolean }

export type AttachmentKind = 'image' | 'pdf' | 'audio' | 'archive' | 'markdown' | 'table' | 'code'

const AUDIO = new Set(['mp3', 'wav', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'flac', 'weba'])

export const attachmentName = (file: string): string => file.split(/[\\/]/).pop() || file

export function attachmentKind(file: string): AttachmentKind {
  const media = filePreviewKind(file)
  if (media) return media
  const extension = /\.([^.]+)$/.exec(attachmentName(file))?.[1].toLowerCase() ?? ''
  if (AUDIO.has(extension)) return 'audio'
  if (extension === 'zip') return 'archive'
  if (extension === 'md' || extension === 'markdown') return 'markdown'
  return extension === 'csv' || extension === 'tsv' ? 'table' : 'code'
}

const fileLines = (files: string[]): string => files.map((f) => `📎 ${attachmentName(f)}`).join('\n')

export const withFileLines = (text: string, files: string[]): string =>
  files.length ? `${text}\n\n${fileLines(files)}`.trim() : text

export function withoutFileLines(text: string, files: string[]): string {
  const lines = fileLines(files)
  return files.length && text.endsWith(lines) ? text.slice(0, -lines.length).trimEnd() : text
}

export function messageFiles(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((f): f is string => typeof f === 'string' && f !== '') : []
}
