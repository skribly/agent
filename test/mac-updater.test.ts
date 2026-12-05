/*
 * This test file verifies macOS updater archive selection and numeric version comparison.
 * It protects update checks and package selection for macOS releases.
 */

import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, net: { fetch: vi.fn<(...args: unknown[]) => unknown>() } }))
vi.mock('../src/main/env', () => ({ run: vi.fn<(...args: unknown[]) => unknown>() }))

const { parseLatestMac, newer } = await import('../src/main/services/mac-updater')

const YML = `version: 1.0.9
files:
  - url: Skribly-1.0.9-arm64-mac.zip
    sha512: AAA==
    size: 120
  - url: Skribly-1.0.9-arm64.dmg
    sha512: BBB==
  - url: Skribly-1.0.9-x64-mac.zip
    sha512: CCC==
    size: 130
path: Skribly-1.0.9-arm64-mac.zip
sha512: AAA==
releaseDate: '2026-10-29T19:00:00.000Z'
`

describe('mac-updater', () => {
  it('wybiera zip dla architektury', () => {
    expect(parseLatestMac(YML, 'arm64')).toEqual({
      version: '1.0.9',
      url: 'Skribly-1.0.9-arm64-mac.zip',
      sha512: 'AAA==',
      size: 120
    })
    expect(parseLatestMac(YML, 'x64')?.url).toBe('Skribly-1.0.9-x64-mac.zip')
  })
  it('porównuje wersje liczbowo', () => {
    expect(newer('1.0.10', '1.0.9')).toBe(true)
    expect(newer('1.0.9', '1.0.9')).toBe(false)
    expect(newer('0.1.0', '1.0.7')).toBe(false)
  })
})
