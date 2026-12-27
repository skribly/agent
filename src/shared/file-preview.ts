/*
 * Which files of the Code view open as a preview instead of as text: images (PNG, JPEG, GIF, WebP, BMP, SVG, ICO and
 * AVIF) and PDF files. Today such a file is binary, so the editor only says it is too large or binary. The preview is
 * a data URL read by the main process from inside the project folder, at most PREVIEW_LIMIT_BYTES. An SVG is shown
 * through an image element, which runs no script in it.
 */

export const PREVIEW_LIMIT_BYTES = 25 * 1024 * 1024

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  avif: 'image/avif'
}

export type FilePreviewKind = 'image' | 'pdf'

const extension = (path: string): string => {
  const name = path.replace(/\\/g, '/').split('/').pop() || ''
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export function filePreviewKind(path: string): FilePreviewKind | undefined {
  const ext = extension(path)
  if (ext === 'pdf') return 'pdf'
  return Object.hasOwn(IMAGE_TYPES, ext) ? 'image' : undefined
}

export function filePreviewMime(path: string): string | undefined {
  const ext = extension(path)
  if (ext === 'pdf') return 'application/pdf'
  return Object.hasOwn(IMAGE_TYPES, ext) ? IMAGE_TYPES[ext] : undefined
}
