/*
 * Converts Markdown text into sanitized HTML with common Markdown extensions.
 * It is used to safely render tracker and skill descriptions in the interface.
 */

import DOMPurify from 'dompurify'
import { marked } from 'marked'

marked.setOptions({ gfm: true, breaks: true })

export function renderMarkdown(text: string): string {
  return DOMPurify.sanitize(marked.parse(text || '', { async: false }) as string)
}
