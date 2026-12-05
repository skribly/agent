/*
 * Reads and rewrites the STATE.md of a task folder through the containment helper: a task folder lives in a project that
 * may come from a repository, so a link in the path, a STATE.md that is not a regular file or a path that leaves the
 * project is refused and the caller skips the task. Writes replace the file by a rename, never through a link.
 */
import path from 'node:path'
import fs from 'node:fs'
import { inside, readInside, replaceFile } from './contained'

const STATE_LIMIT = 1_000_000

const parts = (projectPath: string, dir: string, name: string): string[] =>
  path.relative(projectPath, path.join(dir, name)).split(path.sep)

export function readTaskState(projectPath: string, dir: string): string {
  return readInside(projectPath, parts(projectPath, dir, 'STATE.md'), STATE_LIMIT)?.toString('utf8') ?? ''
}

export function writeTaskState(projectPath: string, dir: string, text: string): void {
  replaceFile(projectPath, parts(projectPath, dir, 'STATE.md'), text)
}

export const taskParts = parts

export function removeTaskPart(projectPath: string, dir: string, name: string): void {
  const folder = inside(projectPath, path.relative(projectPath, dir).split(path.sep), 'dir')
  if (folder) fs.rmSync(path.join(folder, name), { recursive: true, force: true })
}

export function readTaskText(projectPath: string, dir: string, name: string): string | undefined {
  return readInside(projectPath, parts(projectPath, dir, name), STATE_LIMIT)?.toString('utf8')
}

export function writeTaskText(projectPath: string, dir: string, name: string, text: string): void {
  replaceFile(projectPath, parts(projectPath, dir, name), text)
}
