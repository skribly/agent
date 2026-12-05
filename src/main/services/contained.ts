/*
 * Containment helper for the Extensions store: every read, write and removal under a trusted base folder walks from
 * the base to the target one component at a time with lstat. A component that is a symbolic link (or a junction),
 * that is not a directory where a directory is expected, or a target that is not a regular file where a file is
 * expected, is refused, and so is a target whose real path leaves the real path of the base. New files are created
 * exclusively, so a write never follows a link that appears at the last moment, and files are opened without
 * following a link where the platform allows it. The base itself is trusted (the app's data folder or a project the
 * person added); everything below it may come from a repository and is treated as hostile.
 */
import fs from 'node:fs'
import path from 'node:path'
import { AdditionError } from '@shared/additions'

export type Want = 'dir' | 'file'

const NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0

const refuse = (): never => {
  throw new AdditionError(
    'Odmowa: ścieżka w folderze dodatków prowadzi przez dowiązanie symboliczne albo poza ten folder.'
  )
}

export const segmentOk = (s: string): boolean =>
  Boolean(s) && s !== '.' && s !== '..' && !/[\\/\0]/.test(s) && !/^[A-Za-z]:/.test(s)

const lstatOf = (p: string): fs.Stats | undefined => {
  try {
    return fs.lstatSync(p)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ENOTDIR')
      return undefined
    throw error
  }
}

const realBase = (base: string): string => {
  try {
    return fs.realpathSync(base)
  } catch {
    return refuse()
  }
}

const within = (real: string, root: string): boolean =>
  real === root || real.startsWith(root.endsWith(path.sep) ? root : root + path.sep)

export function inside(base: string, parts: string[], want: Want): string | undefined {
  if (!parts.every(segmentOk)) refuse()
  if (!fs.existsSync(base)) return undefined
  const root = realBase(base)
  let at = base
  for (let i = 0; i < parts.length; i++) {
    at = path.join(at, parts[i])
    const stat = lstatOf(at)
    if (!stat) return undefined
    if (stat.isSymbolicLink()) refuse()
    const last = i === parts.length - 1
    if (!last && !stat.isDirectory()) refuse()
    if (last && (want === 'dir' ? !stat.isDirectory() : !stat.isFile())) refuse()
  }
  if (!within(fs.realpathSync(at), root)) refuse()
  return at
}

export function ensureDir(base: string, parts: string[]): string {
  if (!parts.every(segmentOk)) refuse()
  fs.mkdirSync(base, { recursive: true })
  const root = realBase(base)
  let at = base
  for (const part of parts) {
    at = path.join(at, part)
    let stat = lstatOf(at)
    if (!stat) {
      try {
        fs.mkdirSync(at)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
      stat = lstatOf(at)
    }
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) refuse()
  }
  if (!within(fs.realpathSync(at), root)) refuse()
  return at
}

export function writeNew(base: string, parts: string[], data: Buffer | string): string {
  const dir = ensureDir(base, parts.slice(0, -1))
  const name = parts[parts.length - 1]
  if (!segmentOk(name)) refuse()
  const target = path.join(dir, name)
  fs.writeFileSync(target, data, { flag: 'wx' })
  return target
}

export function replaceFile(base: string, parts: string[], data: Buffer | string): string {
  const dir = ensureDir(base, parts.slice(0, -1))
  const name = parts[parts.length - 1]
  inside(base, parts, 'file')
  const tmp = `${name}.${process.pid}.${Math.random().toString(36).slice(2, 10)}.tmp`
  const tmpPath = writeNew(base, [...parts.slice(0, -1), tmp], data)
  const target = path.join(dir, name)
  try {
    fs.renameSync(tmpPath, target)
  } catch (error) {
    fs.rmSync(tmpPath, { force: true })
    throw error
  }
  return target
}

export function readNoFollow(file: string, limit: number): Buffer {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | NOFOLLOW)
  try {
    const stat = fs.fstatSync(fd)
    if (!stat.isFile()) refuse()
    if (stat.size > limit) throw new AdditionError('Plik w folderze dodatków jest za duży.')
    return fs.readFileSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

export function readInside(base: string, parts: string[], limit: number): Buffer | undefined {
  const file = inside(base, parts, 'file')
  return file ? readNoFollow(file, limit) : undefined
}

export function removeInside(base: string, parts: string[]): boolean {
  const dir = inside(base, parts, 'dir')
  if (!dir) return false
  const gone = path.join(
    path.dirname(dir),
    `.${path.basename(dir)}.${process.pid}.${Math.random().toString(36).slice(2, 10)}.removing`
  )
  fs.renameSync(dir, gone)
  fs.rmSync(gone, { recursive: true, force: true })
  return true
}
