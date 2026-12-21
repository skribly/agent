/*
 * Tests that the switch "no network calls by the app" stays on when settings.json exists but cannot be read. A damaged
 * file read as the defaults, so the switch showed as off and the calls went out although the person had switched them
 * off. A missing file is still the defaults (a first start), and saving the settings again clears the problem.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))

let dir = ''
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'switch unreadable '))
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

describe('network switch and an unreadable settings file', () => {
  it('is off for a first start with no file', async () => {
    const { networkBlocked } = await load()
    expect(networkBlocked('web-audit', 'https://example.test/')).toBe(false)
  })

  it('is on when the file holds broken JSON, and stays loopback-open', async () => {
    fs.writeFileSync(path.join(dir, 'settings.json'), '{"networkOff": true, "theme": ')
    const { networkBlocked } = await load()
    expect(networkBlocked('web-audit', 'https://example.test/')).toBe(true)
    expect(networkBlocked('web-audit', 'http://127.0.0.1:3000/')).toBe(false)
  })

  it('follows the saved value again after the settings are written', async () => {
    fs.writeFileSync(path.join(dir, 'settings.json'), 'not json')
    const { networkBlocked, setSettings } = await load()
    expect(networkBlocked('web-audit', 'https://example.test/')).toBe(true)
    setSettings({ networkOff: false })
    expect(networkBlocked('web-audit', 'https://example.test/')).toBe(false)
  })

  it('follows a readable file as before', async () => {
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ networkOff: true }))
    const { networkBlocked } = await load()
    expect(networkBlocked('web-audit', 'https://example.test/')).toBe(true)
  })
})
