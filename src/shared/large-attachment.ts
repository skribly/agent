/*
 * Decides what happens to a pasted image that is too large to attach: when it has a local file path, the path goes
 * into the draft instead of the image being refused. An image without a path (a screenshot on the clipboard) is still
 * refused as before.
 */

export const ATTACHMENT_LIMIT_BYTES = 25 * 1024 * 1024

export function tooLargeToAttach(size: number, limit = ATTACHMENT_LIMIT_BYTES): boolean {
  return size > limit
}

export function pathForDraft(path: string): string {
  const clean = path.trim()
  if (!clean) return ''
  return /\s/.test(clean) ? `"${clean.replace(/"/g, '\\"')}"` : clean
}

export function draftWithPath(draft: string, path: string): string {
  const piece = pathForDraft(path)
  if (!piece) return draft
  return draft.trim() ? `${draft.trimEnd()} ${piece}` : piece
}
