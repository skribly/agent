/*
 * Decides what happens to a file that is too large to attach to a chat message: when it has a local path, the path goes
 * into the draft instead of the file being refused, however the file was added (picked, dropped or pasted). A file
 * without a path, such as a screenshot on the clipboard, is still refused as before. The main process remembers which
 * paths were offered this way, so the agent may read the folder of such a file when the message names it, as it may
 * read the folder of an attached file.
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

export function splitLarge(files: string[], large: string[] = []): { attach: string[]; draft: string[] } {
  const over = new Set(large)
  return { attach: files.filter((f) => !over.has(f)), draft: files.filter((f) => over.has(f)) }
}

export function namedPaths(text: string, paths: Iterable<string>): string[] {
  return [...paths].filter((path) => text.includes(path) || text.includes(pathForDraft(path)))
}
