/*
 * Turns a mixed list of files and folders into the files that can be attached to a message. Folders are walked, skipping
 * dependency, build, hidden and cache directories (src/shared/attach-folder.ts). A folder larger than the cap is cut off
 * and the result is marked truncated when the cap is hit. Symbolic links are not followed. The folder, the index and the stash are not touched.
 * Files over the attachment limit are also listed as large, because the composer writes their path into the draft
 * instead of attaching them. The last LARGE_KEPT of them are remembered until the app closes, and namedLargeFiles gives
 * the ones a message names, so the agent can read a file the person picked, never another path that stands in a text.
 */
import fs from 'node:fs'
import path from 'node:path'
import { ATTACH_FOLDER_LIMIT, isAttachSkipped, type ExpandedAttachments } from '@shared/attach-folder'
import { namedPaths, tooLargeToAttach } from '@shared/large-attachment'
import { untilSequential } from '../sequential'

const LARGE_KEPT = 200
const offered = new Set<string>()

export const namedLargeFiles = (text: string): string[] => namedPaths(text, offered)

async function largeOf(files: string[]): Promise<string[]> {
  const sizes = await Promise.all(
    files.map((file) =>
      fs.promises.stat(file).then(
        (stat) => stat.size,
        () => 0
      )
    )
  )
  const large = files.filter((_, i) => tooLargeToAttach(sizes[i]))
  for (const file of large) {
    offered.delete(file)
    offered.add(file)
  }
  for (const file of [...offered].slice(0, Math.max(0, offered.size - LARGE_KEPT))) offered.delete(file)
  return large
}

async function walk(root: string, limit: number): Promise<string[]> {
  const files: string[] = []
  const visit = async (dir: string): Promise<boolean> => {
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
    } catch {
      return false
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    return untilSequential(entries, async (entry) => {
      if (isAttachSkipped(entry.name) || entry.isSymbolicLink()) return false
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) return visit(full)
      if (entry.isFile()) files.push(full)
      return files.length >= limit
    })
  }
  await visit(root)
  return files
}

export async function expandAttachments(paths: string[]): Promise<ExpandedAttachments> {
  const files: string[] = []
  let truncated = false
  const room = () => ATTACH_FOLDER_LIMIT - files.length
  const list = Array.isArray(paths) ? paths.filter((p) => typeof p === 'string') : []
  await untilSequential([...new Set(list)], async (item) => {
    if (room() <= 0) {
      truncated = true
      return true
    }
    let stat: fs.Stats
    try {
      stat = await fs.promises.stat(item)
    } catch {
      return false
    }
    if (stat.isFile()) {
      files.push(item)
      return false
    }
    if (!stat.isDirectory()) return false
    const found = await walk(item, room() + 1)
    files.push(...found.slice(0, room()))
    if (found.length > room()) {
      truncated = true
      return true
    }
    return false
  })
  const large = await largeOf(files)
  return { files, ...(truncated ? { truncated } : {}), ...(large.length ? { large } : {}) }
}
