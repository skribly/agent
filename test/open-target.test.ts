/*
 * Tests of the path check before openInEditor: only an existing absolute path without `..` segments is opened, and
 * with no editor chosen (the system opens the file) a type that runs a program is refused: by its name (also the name
 * behind a symbolic link) and, outside Windows, by its execute bit.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { openTarget } from '../src/main/open-target'

const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-open-'))
const note = path.join(root, 'notes.md')
const tool = path.join(root, 'tool.EXE')
const terminal = path.join(root, 'notes.terminal')
const launcher = path.join(root, 'app.appref-ms')
const script = path.join(root, 'build-tool')
const disguised = path.join(root, 'readme.md')
fs.writeFileSync(note, '# notes')
fs.writeFileSync(tool, '')
fs.writeFileSync(terminal, '<plist/>')
fs.writeFileSync(launcher, '')
fs.writeFileSync(script, '#!/bin/sh\necho run\n', { mode: 0o755 })
fs.chmodSync(script, 0o755)
fs.symlinkSync(terminal, disguised)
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

  it('refuses through the system the launcher types of macOS and Windows and a link that hides one', () => {
    expect(() => openTarget(terminal, true)).toThrow(/uruchamia program/)
    expect(() => openTarget(launcher, true)).toThrow(/uruchamia program/)
    expect(() => openTarget(disguised, true)).toThrow(/uruchamia program/)
    expect(openTarget(terminal, false)).toBe(terminal)
  })

  it('refuses through the system a file with an execute bit outside Windows, whatever its name', () => {
    expect(() => openTarget(script, true, 'darwin')).toThrow(/uruchamia program/)
    expect(() => openTarget(script, true, 'linux')).toThrow(/uruchamia program/)
    expect(openTarget(script, true, 'win32')).toBe(script)
    expect(openTarget(script, false, 'darwin')).toBe(script)
    expect(openTarget(root, true, 'darwin')).toBe(root)
  })
})
