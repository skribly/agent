/*
 * Tests saving a copy of a project file: the copy has the same bytes, a folder is refused, and a path outside the
 * project is refused.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copyOut } from '../src/main/services/files'

describe('copy a project file out', () => {
  let base: string
  let project: string

  beforeEach(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'file-save-as-'))
    project = path.join(base, 'project')
    fs.mkdirSync(path.join(project, 'docs'), { recursive: true })
    fs.writeFileSync(path.join(project, 'docs', 'a.bin'), Buffer.from([0, 1, 2, 255]))
    fs.writeFileSync(path.join(base, 'outside.txt'), 'outside')
  })

  afterEach(() => {
    fs.rmSync(base, { recursive: true, force: true })
  })

  it('copies the bytes to the chosen path', () => {
    const target = path.join(base, 'copy.bin')
    copyOut(project, 'docs/a.bin', target)
    expect([...fs.readFileSync(target)]).toEqual([0, 1, 2, 255])
  })

  it('refuses a folder', () => {
    expect(() => copyOut(project, 'docs', path.join(base, 'copy'))).toThrow('To nie jest plik.')
  })

  it('refuses a path outside the project', () => {
    expect(() => copyOut(project, '../outside.txt', path.join(base, 'copy.txt'))).toThrow(
      'Ścieżka poza katalogiem projektu.'
    )
  })
})
