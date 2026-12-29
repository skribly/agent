/*
 * Converts Markdown text into sanitized HTML with common Markdown extensions and LaTeX formulas (math.ts).
 * It is used to safely render tracker and skill descriptions in the interface.
 */

import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { mathExtension } from './math'

marked.setOptions({ gfm: true, breaks: true })
marked.use(mathExtension)

export function renderMarkdown(text: string): string {
  return DOMPurify.sanitize(marked.parse(text || '', { async: false }) as string)
}
