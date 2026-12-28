/*
 * Which files of the Code view open as a preview instead of as text: images (PNG, JPEG, GIF, WebP, BMP, SVG, ICO and
 * AVIF) and PDF files. The preview of an image is a data URL read by the main process from inside the project folder,
 * at most PREVIEW_LIMIT_BYTES. An SVG is shown through an image element, which runs no script in it, and is also text,
 * so its tab switches between the picture and the source. A PDF is not drawn in the window: Chromium blocks its PDF
 * viewer in a sandboxed frame, and a frame without the sandbox would need plugins switched on in the main window. Its
 * tab offers to open it in the system's PDF reader.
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

export const isSvgFile = (path: string): boolean => extension(path) === 'svg'

export const filePreviewOnOpen = (path: string, alreadyOpen: boolean, jump?: boolean): boolean =>
  Boolean(filePreviewKind(path)) && !alreadyOpen && !jump

export function imageMime(path: string): string | undefined {
  const ext = extension(path)
  return Object.hasOwn(IMAGE_TYPES, ext) ? IMAGE_TYPES[ext] : undefined
}
