/*
 * Lists the files of a Git repository for the file tree and for the search: tracked and new ones, without the ignored.
 * Git names a repository that lies inside another one only as its folder (a new one with a slash at the end, an added
 * one and a submodule as an entry with mode 160000), so its own files are listed from that repository. One without files
 * or not checked out stays as a path that ends with a slash. The file system monitor is off, because a repository inside
 * could name a command there.
 */
import fs from 'node:fs'
import path from 'node:path'
import { eachSequential } from '../sequential'
import { git } from './git'

const LIST = ['-c', 'core.fsmonitor=false', 'ls-files', '--stage', '--cached', '--others', '--exclude-standard', '-z']
const STAGED = /^(\d{6}) [\da-f]{40,64} \d\t/
const AT_ONCE = 8

const isCheckedOut = (dir: string): boolean => {
  try {
    return fs.lstatSync(dir).isDirectory() && fs.existsSync(path.join(dir, '.git'))
  } catch {
    return false
  }
}

const parse = (line: string): string => {
  const staged = STAGED.exec(line)
  if (!staged) return line
  const file = line.slice(staged[0].length)
  return staged[1] === '160000' ? `${file}/` : file
}

export async function repoFiles(root: string, limit: number): Promise<string[]> {
  const found = new Set((await git(root, LIST)).split('\0').filter(Boolean).map(parse))
  const files = [...found].filter((file) => !file.endsWith('/'))
  const inner = [...found].filter((file) => file.endsWith('/'))
  const groups = Array.from({ length: Math.ceil(inner.length / AT_ONCE) }, (_, i) =>
    inner.slice(i * AT_ONCE, (i + 1) * AT_ONCE)
  )
  await eachSequential(groups, async (group) => {
    const room = limit - files.length
    if (room <= 0) return
    const lists = await Promise.all(
      group.map(async (dir) => {
        const full = path.join(root, dir)
        const own = isCheckedOut(full) ? await repoFiles(full, room).catch(() => []) : []
        return own.length ? own.map((file) => dir + file) : [dir]
      })
    )
    for (const list of lists) files.push(...list.slice(0, Math.max(0, limit - files.length)))
  })
  return files.slice(0, limit)
}
