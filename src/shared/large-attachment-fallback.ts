/*
 * Splits candidate composer attachments into inline-allowed files and oversized
 * files whose local paths are inserted into the draft text instead of failing.
 */

export interface CandidateAttachment {
  name: string
  path: string
  sizeBytes: number
  mimeType?: string
}

export interface AttachmentFallbackResult {
  attached: CandidateAttachment[]
  insertedPaths: string[]
  draftText: string
}

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024

function formatPathReference(filePath: string): string {
  const clean = filePath.trim()
  return /\s/.test(clean) ? `"${clean}"` : clean
}

export function applyLargeAttachmentFallback(
  draftText: string,
  candidates: readonly CandidateAttachment[],
  maxBytes = DEFAULT_MAX_BYTES
): AttachmentFallbackResult {
  const limit = Math.max(1, maxBytes)
  const attached: CandidateAttachment[] = []
  const insertedPaths: string[] = []

  for (const item of candidates) {
    if (item.sizeBytes <= limit) {
      attached.push(item)
    } else if (item.path.trim()) {
      insertedPaths.push(item.path.trim())
    }
  }

  if (insertedPaths.length === 0) {
    return { attached, insertedPaths, draftText }
  }

  const refs = insertedPaths.map(formatPathReference).join('\n')
  const trimmed = draftText.trimEnd()
  const nextDraft = trimmed ? `${trimmed}\n${refs}` : refs

  return {
    attached,
    insertedPaths,
    draftText: nextDraft
  }
}
