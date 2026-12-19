/*
 * Tests of the file argument of files.read, files.write and files.stat: a path that is not a string, such as an array,
 * is refused with "Niepoprawna ścieżka pliku." instead of a Node error that names the internal argument
 * ("The "paths[1]" argument must be of type string"), and files.stat answers null for it as it does for a missing file.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
const files = await import('../src/main/services/files')

let dir: string

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-file-type-'))
  fs.writeFileSync(path.join(dir, 'a.txt'), 'A')
})

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('file path type', () => {
  it('refuses a read of a path that is not a string with a plain message', () => {
    expect(() => files.read(dir, ['a.txt'] as unknown as string)).toThrow('Niepoprawna ścieżka pliku.')
  })

  it('refuses a write to a path that is not a string with a plain message', () => {
    expect(() => files.write(dir, { path: 'a.txt' } as unknown as string, 'B')).toThrow('Niepoprawna ścieżka pliku.')
    expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8')).toBe('A')
  })

  it('answers null for a stat of a path that is not a string', () => {
    expect(files.stat(dir, ['a.txt'] as unknown as string)).toBeNull()
  })

  it('still reads, writes and stats a string path', () => {
    expect(files.read(dir, 'a.txt').content).toBe('A')
    files.write(dir, 'b.txt', 'B')
    expect(files.stat(dir, 'b.txt')?.size).toBe(1)
  })
})
