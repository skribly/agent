/*
 * saveUserLanguage (src/main/services/user-languages.ts) keeps the first 80 UTF-16 units of a language name. A name
 * with an emoji at the cut must not end in half of a surrogate pair, which shows as a replacement character.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { UserLanguage } from '../src/shared/types'

vi.mock('electron', () => import('./helpers/electron'))

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-lang-name-'))

beforeAll(() => {
  process.env.SKRIBLY_DATA_DIR = dataDir
})
afterAll(() => {
  delete process.env.SKRIBLY_DATA_DIR
  fs.rmSync(dataDir, { recursive: true, force: true })
})

const language = (name: string): UserLanguage => ({ code: 'eo', name, strings: {}, updated: '', from: 'new' })

describe('saveUserLanguage name', () => {
  it('keeps short names and cuts long ones to 80 units', async () => {
    const { saveUserLanguage } = await import('../src/main/services/user-languages')
    expect(saveUserLanguage(language('  Esperanto  ')).name).toBe('Esperanto')
    expect(saveUserLanguage(language('x'.repeat(100))).name).toBe('x'.repeat(80))
  })

  it('does not cut an emoji in half at the 80th unit', async () => {
    const { saveUserLanguage } = await import('../src/main/services/user-languages')
    const saved = saveUserLanguage(language(`${'a'.repeat(79)}😀tail`))
    expect(LONE_SURROGATE.test(saved.name)).toBe(false)
  })
})
