/*
 * Read-only file access of the importers. Every read goes through here: the path is resolved with its symbolic links
 * and must stay inside the home folder (a link that points out of it is refused), only regular files are read, and a
 * file larger than the limit is skipped, so a source file cannot make the app read something else or fill memory.
 * Nothing in the importers writes to a path that came from another tool.
 */
import fs from 'node:fs'
import path from 'node:path'

export const READ_LIMIT = 512 * 1024

export class OutsideHome extends Error {}

const realHome = (home: string): string => {
  try {
    return fs.realpathSync(home)
  } catch {
    return path.resolve(home)
  }
}

export function insideHome(home: string, target: string): boolean {
  const root = realHome(home)
  let real: string
  try {
    real = fs.realpathSync(target)
  } catch {
    real = path.resolve(target)
  }
  return real === root ? false : real.startsWith(root + path.sep)
}

export function readText(home: string, file: string, limit = READ_LIMIT): string | undefined {
  let stat: fs.Stats
  try {
    stat = fs.statSync(file)
  } catch {
    return undefined
  }
  if (!insideHome(home, file)) throw new OutsideHome(file)
  if (!stat.isFile() || stat.size > limit) return undefined
  return fs.readFileSync(file, 'utf8')
}

export function readJsonFile(home: string, file: string, limit = READ_LIMIT): unknown {
  const text = readText(home, file, limit)
  if (text === undefined) return undefined
  return JSON.parse(text)
}

export function listDir(home: string, dir: string): string[] {
  try {
    if (!fs.statSync(dir).isDirectory()) return []
  } catch {
    return []
  }
  if (!insideHome(home, dir)) throw new OutsideHome(dir)
  return fs.readdirSync(dir).toSorted()
}
