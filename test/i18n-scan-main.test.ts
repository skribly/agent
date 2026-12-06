/*
 * Tests the main-process scan of the i18n coverage check on a made-up source folder: a plain Polish error, the
 * Polish fallback of `new Error(x || '...')` and a Polish template literal (values as {0}) are found, while English
 * texts and calls that only pass a variable are not.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { scanMain } from '../scripts/lib/i18n-scan.mjs'

let root: string

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-i18n-scan-'))
  fs.mkdirSync(path.join(root, 'src/main'), { recursive: true })
  fs.mkdirSync(path.join(root, 'src/shared'), { recursive: true })
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

describe('scanMain', () => {
  it('finds plain, fallback and template errors with Polish text', () => {
    fs.writeFileSync(
      path.join(root, 'src/main/a.ts'),
      [
        "throw new Error('Nie udało się zapisać.')",
        "throw new Error(r.stderr.trim() || 'Nie udało się zmienić pull requesta.')",
        "throw new Error(r.stderr.trim() || r.stdout.trim() || 'Brak commitów.')",
        'throw new Error(`Plik ${file} już istnieje.`)',
        "throw new Error('Plain English text.')",
        'throw new Error(message)',
        "throw new Error(r.stderr || 'English fallback.')"
      ].join('\n')
    )
    const found = [...scanMain(root).found.keys()].toSorted()
    expect(found).toEqual([
      'Brak commitów.',
      'Nie udało się zapisać.',
      'Nie udało się zmienić pull requesta.',
      'Plik {0} już istnieje.'
    ])
  })
})
