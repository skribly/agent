/*
 * Pure helpers for the chat composer: a large paste becomes a text file so the
 * prompt stays short. A modifier still pastes the same text inline.
 */
export const LARGE_PASTE_CHARS = 4000
export const LARGE_PASTE_LINES = 50

export function shouldPasteAsFile(text: string, inline = false): boolean {
  if (inline || !text) return false
  if (text.length >= LARGE_PASTE_CHARS) return true
  let lines = 1
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c === 10) lines++
    else if (c === 13 && text.charCodeAt(i + 1) !== 10) lines++
  }
  return lines >= LARGE_PASTE_LINES
}

export function pasteFileName(at = new Date()): string {
  const y = at.getFullYear()
  const m = String(at.getMonth() + 1).padStart(2, '0')
  const d = String(at.getDate()).padStart(2, '0')
  const h = String(at.getHours()).padStart(2, '0')
  const min = String(at.getMinutes()).padStart(2, '0')
  const s = String(at.getSeconds()).padStart(2, '0')
  return `paste-${y}-${m}-${d}-${h}${min}${s}.txt`
}

export function textToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}
