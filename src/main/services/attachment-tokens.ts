/*
 * Counts roughly how many tokens the files attached to a message add when the agent reads them, for the estimate above
 * the message field (src/shared/cost-estimate.ts). Only the beginning of a text file is read and the rest is counted at
 * the same density; an image counts as one large picture. A folder, a PDF, a sound, an archive, another binary file and
 * a file that is gone are not guessed: they are counted in `uncounted` and the interface says so.
 */
import fs from 'node:fs'
import path from 'node:path'
import { attachmentKind } from '@shared/attachment-preview'
import { IMAGE_TOKENS, textTokens } from '@shared/cost-estimate'
import type { AttachmentTokens } from '@shared/types'

const SAMPLE_BYTES = 64 * 1024
const MAX_FILES = 500

function sample(file: string, bytes: number): Buffer {
  const buffer = Buffer.alloc(bytes)
  const fd = fs.openSync(file, 'r')
  try {
    return buffer.subarray(0, fs.readSync(fd, buffer, 0, bytes, 0))
  } finally {
    fs.closeSync(fd)
  }
}

function fileTokens(file: unknown): number | undefined {
  if (typeof file !== 'string' || !path.isAbsolute(file) || file.includes('\0')) return undefined
  try {
    const info = fs.statSync(file)
    const kind = attachmentKind(file)
    if (!info.isFile() || kind === 'pdf' || kind === 'audio' || kind === 'archive') return undefined
    if (kind === 'image') return IMAGE_TOKENS
    if (!info.size) return 0
    const start = sample(file, Math.min(info.size, SAMPLE_BYTES))
    if (!start.length || start.subarray(0, 8000).includes(0)) return undefined
    return Math.ceil((textTokens(start.toString('utf8')) * info.size) / start.length)
  } catch {
    return undefined
  }
}

export function attachmentTokens(files: unknown): AttachmentTokens {
  const list = Array.isArray(files) ? files : []
  const out: AttachmentTokens = { tokens: 0, uncounted: Math.max(0, list.length - MAX_FILES) }
  for (const file of list.slice(0, MAX_FILES)) {
    const tokens = fileTokens(file)
    if (tokens === undefined) out.uncounted++
    else out.tokens += tokens
  }
  return out
}
