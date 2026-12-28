/*
 * Tests that the switch "no network calls by the app" stays on when settings.json holds JSON that is not an object
 * (`null`, an array, a string, a number). Such a file parses, but the store reads it as the defaults, so the switch
 * showed as off although the saved value could not be read.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))

let dir = ''
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'switch shape '))
  process.env.SKRIBLY_DATA_DIR = dir
  vi.resetModules()
})
afterEach(() => {
  delete process.env.SKRIBLY_DATA_DIR
  fs.rmSync(dir, { recursive: true, force: true })
})

const load = async () => {
  const settings = await import('../src/main/services/settings')
  const network = await import('../src/main/services/network')
  return { ...settings, ...network }
}

describe('network switch and a settings file that is not an object', () => {
  for (const text of ['null', '[]', '[{"networkOff": true}]', '"x"', '5', 'true']) {
    it(`is on when the file holds ${text}`, async () => {
      fs.writeFileSync(path.join(dir, 'settings.json'), text)
      const { networkBlocked, settingsUnreadable } = await load()
      expect(settingsUnreadable()).toBe(true)
      expect(networkBlocked('web-audit', 'https://example.test/')).toBe(true)
    })
  }

  it('follows an object as before', async () => {
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ networkOff: false }))
    const { networkBlocked, settingsUnreadable } = await load()
    expect(settingsUnreadable()).toBe(false)
    expect(networkBlocked('web-audit', 'https://example.test/')).toBe(false)
  })
})
