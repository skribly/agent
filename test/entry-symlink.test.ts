/*
 * Tests that a script of scripts/ runs when it is started through a symbolic link to its folder, as a checkout kept
 * behind a link is. isEntry resolves both sides to real paths; privacy-doc.mjs is started through a link and writes
 * its file; and no script of scripts/ compares import.meta.url with a file URL built from argv[1] any more, because
 * that comparison is false through a link and the script then did nothing and exited 0.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { isEntry } from '../scripts/lib/is-entry.mjs'

const root = resolve(__dirname, '..')
const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})
const temp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'entry link '))
  made.push(dir)
  return dir
}

describe('entry point of a script', () => {
  it('is recognised through a symbolic link and in a path with a space', () => {
    const base = temp()
    const real = join(base, 'real folder')
    mkdirSync(real)
    cpSync(join(root, 'scripts', 'lib', 'is-entry.mjs'), join(real, 'x.mjs'))
    const link = join(base, 'link')
    symlinkSync(real, link)
    const url = pathToFileURL(join(real, 'x.mjs')).href
    expect(isEntry(url, join(link, 'x.mjs'))).toBe(true)
    expect(isEntry(url, join(real, 'x.mjs'))).toBe(true)
    expect(isEntry(url, join(real, 'other.mjs'))).toBe(false)
    expect(isEntry(url, '')).toBe(false)
    expect(isEntry(url, undefined as unknown as string)).toBe(false)
  })

  it('lets privacy-doc.mjs write its file when it is started through a link', () => {
    const base = temp()
    const real = join(base, 'real folder')
    mkdirSync(join(real, 'scripts', 'lib'), { recursive: true })
    mkdirSync(join(real, 'src', 'renderer', 'src', 'i18n'), { recursive: true })
    mkdirSync(join(real, 'src', 'shared'), { recursive: true })
    mkdirSync(join(real, '.docs', 'reference'), { recursive: true })
    cpSync(join(root, 'scripts', 'privacy-doc.mjs'), join(real, 'scripts', 'privacy-doc.mjs'))
    cpSync(join(root, 'scripts', 'lib', 'is-entry.mjs'), join(real, 'scripts', 'lib', 'is-entry.mjs'))
    cpSync(join(root, 'src/renderer/src/i18n/en.json'), join(real, 'src/renderer/src/i18n/en.json'))
    cpSync(join(root, 'src/shared/privacy.ts'), join(real, 'src/shared/privacy.ts'))
    const link = join(base, 'link')
    symlinkSync(real, link)
    const run = spawnSync(process.execPath, [join(link, 'scripts', 'privacy-doc.mjs')], { encoding: 'utf8' })
    expect(run.status).toBe(0)
    expect(existsSync(join(real, '.docs', 'reference', 'privacy.md'))).toBe(true)
    expect(readFileSync(join(real, '.docs', 'reference', 'privacy.md'), 'utf8').length).toBeGreaterThan(100)
  })

  it('has no script that compares import.meta.url with a file URL built from argv[1]', () => {
    const offenders = readdirSync(join(root, 'scripts'))
      .filter((name) => name.endsWith('.mjs'))
      .filter((name) =>
        /import\.meta\.url\s*(?:===|==)\s*(?:pathToFileURL|`file:)/u.test(
          readFileSync(join(root, 'scripts', name), 'utf8')
        )
      )
    expect(offenders).toEqual([])
  })
})
