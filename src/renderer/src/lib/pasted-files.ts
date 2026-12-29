/*
 * What the chat composer does with files on the clipboard. A file with a path on this computer is attached by that path,
 * and one over the size limit then ends up as a path in the draft (src/shared/large-attachment.ts). An image within the
 * limit, and any file without a path such as a screenshot, is first saved as a copy in the attachments folder. A file
 * without a path over the limit is refused.
 */

import { tooLargeToAttach } from '@shared/large-attachment'

export interface PastedFiles {
  paths: string[]
  refused: number
}

const CHUNK = 0x8000

async function base64Of(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += CHUNK) parts.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)))
  return btoa(parts.join(''))
}

export async function pastedFiles(
  files: File[],
  pathOf: (file: File) => string,
  save: (name: string, base64: string) => Promise<string>
): Promise<PastedFiles> {
  const placed = await Promise.all(
    files.map(async (file) => {
      const path = pathOf(file)
      const large = tooLargeToAttach(file.size)
      if (path && (large || !file.type.startsWith('image/'))) return path
      return large ? undefined : save(file.name || 'image.png', await base64Of(file))
    })
  )
  const paths = placed.filter((p): p is string => p !== undefined)
  return { paths, refused: placed.length - paths.length }
}
