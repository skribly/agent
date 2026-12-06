/*
 * Tests of the path check before openInEditor: only an existing absolute path without `..` segments is opened, and
 * with no editor chosen (the system opens the file) a type that runs a program is refused.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { openTarget } from '../src/main/open-target'

const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-open-'))
const note = path.join(root, 'notes.md')
const tool = path.join(root, 'tool.EXE')
fs.writeFileSync(note, '# notes')
fs.writeFileSync(tool, '')
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

describe('openTarget', () => {
  it('answers an existing absolute path', () => {
    expect(openTarget(note, false)).toBe(note)
    expect(openTarget(note, true)).toBe(note)
    expect(openTarget(`${root}//notes.md`, true)).toBe(note)
  })

  it('refuses a missing, empty, relative or non-string path', () => {
    expect(() => openTarget(path.join(root, 'gone.md'), false)).toThrow(/Nie ma takiego pliku do otwarcia/)
    expect(() => openTarget('', false)).toThrow(/Brak ścieżki/)
    expect(() => openTarget('notes.md', false)).toThrow(/pełną ścieżkę/)
    expect(() => openTarget('--install-extension', false)).toThrow(/pełną ścieżkę/)
    expect(() => openTarget(42, false)).toThrow(/Brak ścieżki/)
  })

  it('refuses a path that climbs out with .., as a findings file of a repository could ask', () => {
    const climb = `${root}/../${path.basename(root)}/notes.md`
    expect(fs.existsSync(climb)).toBe(true)
    expect(() => openTarget(climb, false)).toThrow(/„..”/)
    expect(() => openTarget(`${root}\\..\\x`, false)).toThrow(/„..”/)
  })

  it('lets an editor open a program file but never the system', () => {
    expect(openTarget(tool, false)).toBe(tool)
    expect(() => openTarget(tool, true)).toThrow(/uruchamia program/)
  })
})
