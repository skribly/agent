/*
 * Which attached files can be marked before they go to an agent, and the name of the marked copy.
 * The tools themselves (pen, arrow, box, text) live in the editor; this module only recognises an image path
 * and builds a stable file name for the copy that carries the marks. It also sizes the text written on an image:
 * the size follows the width of the image, so the text stays readable on a small picture and on a large screenshot.
 */

const IMAGE = /\.(?:png|jpe?g|gif|webp|bmp)$/i

export const isImagePath = (file: string): boolean => IMAGE.test(file.replace(/\\/g, '/').split('/').pop() || '')

export const annotatedName = (file: string): string => {
  const base = file.replace(/\\/g, '/').split('/').pop() || 'image.png'
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return `${base}-oznaczone.png`
  const stem = base.slice(0, dot)
  const ext = base.slice(dot)
  return stem.endsWith('-oznaczone') ? base : `${stem}-oznaczone${ext}`
}

export const ANNOTATION_TEXT_MAX = 120

export function annotationTextSize(imageWidth: number): number {
  return Math.round(Math.min(72, Math.max(14, imageWidth / 30)))
}

export function annotationText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, ANNOTATION_TEXT_MAX)
}
