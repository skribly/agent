/*
 * Classifies composer and chat attachments into preview kinds (code, JSON,
 * Markdown, CSV, image, audio, PDF, ZIP, plain text, or binary) with preview helpers.
 */

export type AttachmentPreviewKind =
  'code' | 'json' | 'markdown' | 'csv' | 'image' | 'audio' | 'pdf' | 'zip' | 'text' | 'binary'

const CODE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'rs',
  'go',
  'java',
  'kt',
  'rb',
  'php',
  'sh',
  'zsh',
  'sql',
  'css',
  'scss',
  'html',
  'xml',
  'yaml',
  'yml',
  'toml'
])
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif'])
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'])

function extensionOf(name: string): string {
  const base = name.trim().toLowerCase()
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot + 1) : ''
}

export function classifyAttachmentPreview(name: string, mimeType?: string): AttachmentPreviewKind {
  const ext = extensionOf(name)
  const mime = mimeType?.trim().toLowerCase() ?? ''

  if (ext === 'json' || ext === 'jsonc' || mime === 'application/json') return 'json'
  if (ext === 'md' || ext === 'markdown' || ext === 'mdx' || mime === 'text/markdown') {
    return 'markdown'
  }
  if (ext === 'csv' || ext === 'tsv' || mime === 'text/csv') return 'csv'
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf'
  if (ext === 'zip' || mime === 'application/zip') return 'zip'
  if (IMAGE_EXTENSIONS.has(ext) || mime.startsWith('image/')) return 'image'
  if (AUDIO_EXTENSIONS.has(ext) || mime.startsWith('audio/')) return 'audio'
  if (CODE_EXTENSIONS.has(ext)) return 'code'
  if (ext === 'txt' || ext === 'log' || mime.startsWith('text/')) return 'text'
  return 'binary'
}

export function formatJsonPreview(raw: string): { formatted: string; valid: boolean } {
  try {
    return { formatted: JSON.stringify(JSON.parse(raw), null, 2), valid: true }
  } catch {
    return { formatted: raw, valid: false }
  }
}

export function parseCsvPreviewRows(raw: string, maxRows = 25): string[][] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, Math.max(1, maxRows))

  const rows: string[][] = []
  for (const line of lines) {
    rows.push(line.split(',').map((cell) => cell.trim().replace(/^"|"$/g, '')))
  }
  return rows
}
