/*
 * Tests the secret store of src/main/store.ts on the asynchronous safeStorage API, against a fake safeStorage.
 *
 * The fake encrypts by a version prefix and a reversal, as Chromium tags its ciphertext ("v10", "v11"): a value the
 * former synchronous encryptString wrote carries the old prefix, and decryptStringAsync reads both, as Electron
 * documents. The cases: a round trip that never writes plain text, an entry written by the old sync format, a rotated
 * key (shouldReEncrypt) that is written back, an unavailable or rejecting backend that keeps the value in memory only
 * and stores it on a later read, two saves at once that both survive, and the one-time warning on Linux when the
 * backend is basic_text. Every case runs on a fresh data folder and a fresh module, so nothing leaks between them.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => ({
  available: true,
  reject: false,
  rotated: false,
  backend: 'gnome_libsecret' as string,
  encrypted: 0
}))

const reverse = (text: string): string => Array.from(text).toReversed().join('')
const encode = (prefix: string, value: string): Buffer => Buffer.from(prefix + reverse(value), 'utf8')

const legacyEncryptString = (value: string): Buffer => encode('v10', value)

vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir() },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => fake.available,
    encryptStringAsync: async (value: string) => {
      if (fake.reject) throw new Error('keyring locked')
      fake.encrypted += 1
      return encode(fake.rotated ? 'v11' : 'v10', value)
    },
    decryptStringAsync: async (data: Buffer) => {
      if (fake.reject) throw new Error('keyring locked')
      const text = data.toString('utf8')
      const prefix = text.slice(0, 3)
      if (prefix !== 'v10' && prefix !== 'v11') throw new Error('not ours')
      return { result: reverse(text.slice(3)), shouldReEncrypt: fake.rotated && prefix === 'v10' }
    },
    getSelectedStorageBackend: () => fake.backend
  }
}))

let dir = ''
const platform = Object.getOwnPropertyDescriptor(process, 'platform') ?? { value: process.platform }

async function freshStore() {
  vi.resetModules()
  return import('../src/main/store')
}

const file = () => path.join(dir, 'secrets.json')
const onDisk = (): Record<string, string> => JSON.parse(fs.readFileSync(file(), 'utf8'))
const diskText = () => (fs.existsSync(file()) ? fs.readFileSync(file(), 'utf8') : '')

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-secrets-'))
  process.env.SKRIBLY_DATA_DIR = dir
  Object.assign(fake, { available: true, reject: false, rotated: false, backend: 'gnome_libsecret', encrypted: 0 })
})

afterEach(() => {
  Object.defineProperty(process, 'platform', platform)
  delete process.env.SKRIBLY_DATA_DIR
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('secrets on the async safeStorage API', () => {
  it('round trip: encrypted on disk, read back, deleted', async () => {
    const store = await freshStore()
    await store.setSecret('tracker:a', 'token-123')
    expect(diskText()).not.toContain('token-123')
    expect(Buffer.from(onDisk()['tracker:a'], 'base64').toString('utf8').startsWith('v10')).toBe(true)
    expect(store.hasSecret('tracker:a')).toBe(true)
    expect(await store.getSecret('tracker:a')).toBe('token-123')

    const again = await freshStore()
    expect(await again.getSecret('tracker:a')).toBe('token-123')
    await again.setSecret('tracker:a', undefined)
    expect(onDisk()).toEqual({})
    expect(again.hasSecret('tracker:a')).toBe(false)
    expect(await again.getSecret('tracker:a')).toBeUndefined()
  })

  it('reads an entry written by the former synchronous encryptString', async () => {
    fs.writeFileSync(file(), JSON.stringify({ 'vcs:old': legacyEncryptString('ghp_legacy').toString('base64') }))
    const store = await freshStore()
    expect(store.hasSecret('vcs:old')).toBe(true)
    expect(await store.getSecret('vcs:old')).toBe('ghp_legacy')
    expect(fake.encrypted).toBe(0)
  })

  it('encrypts again and writes back when the decrypt answers shouldReEncrypt', async () => {
    const old = legacyEncryptString('rotate-me').toString('base64')
    fs.writeFileSync(file(), JSON.stringify({ 'tracker:r': old }))
    fake.rotated = true
    const store = await freshStore()
    expect(await store.getSecret('tracker:r')).toBe('rotate-me')
    const written = onDisk()['tracker:r']
    expect(written).not.toBe(old)
    expect(Buffer.from(written, 'base64').toString('utf8').startsWith('v11')).toBe(true)
    expect(await store.getSecret('tracker:r')).toBe('rotate-me')
    expect(fake.encrypted).toBe(1)
  })

  it.each([
    ['unavailable', () => (fake.available = false)],
    ['rejecting', () => (fake.reject = true)]
  ])('keeps a value in memory when the backend is %s and never writes it to disk', async (_, breakIt) => {
    fs.writeFileSync(file(), JSON.stringify({ 'tracker:x': legacyEncryptString('stale').toString('base64') }))
    breakIt()
    const store = await freshStore()
    await store.setSecret('tracker:x', 'only-in-memory')
    expect(diskText()).not.toContain('only-in-memory')
    expect(onDisk()).toEqual({})
    expect(store.hasSecret('tracker:x')).toBe(true)
    expect(await store.getSecret('tracker:x')).toBe('only-in-memory')
    expect(diskText()).not.toContain('only-in-memory')

    Object.assign(fake, { available: true, reject: false })
    expect(await store.getSecret('tracker:x')).toBe('only-in-memory')
    expect(Object.keys(onDisk())).toEqual(['tracker:x'])
    expect(diskText()).not.toContain('only-in-memory')
    expect(await (await freshStore()).getSecret('tracker:x')).toBe('only-in-memory')
  })

  it('answers undefined while a decrypt is rejected and reads the value once it works again', async () => {
    fs.writeFileSync(file(), JSON.stringify({ 'tracker:l': legacyEncryptString('later').toString('base64') }))
    const store = await freshStore()
    fake.reject = true
    expect(await store.getSecret('tracker:l')).toBeUndefined()
    expect(store.hasSecret('tracker:l')).toBe(true)
    fake.reject = false
    expect(await store.getSecret('tracker:l')).toBe('later')
  })

  it('keeps both entries when two saves run at once', async () => {
    const store = await freshStore()
    await Promise.all([store.setSecret('tracker:1', 'one'), store.setSecret('vcs:2', 'two')])
    expect(Object.keys(onDisk()).toSorted()).toEqual(['tracker:1', 'vcs:2'])
    expect(await store.getSecret('tracker:1')).toBe('one')
    expect(await store.getSecret('vcs:2')).toBe('two')
  })

  it('applies a save and a delete of one key in the order they were asked', async () => {
    const store = await freshStore()
    const save = store.setSecret('tracker:o', 'first')
    const remove = store.setSecret('tracker:o', undefined)
    await Promise.all([save, remove])
    expect(onDisk()).toEqual({})
    expect(await store.getSecret('tracker:o')).toBeUndefined()
  })
})

describe('the basic_text warning on Linux', () => {
  it('warns once, on the first save, when secrets are only obfuscated', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' })
    fake.backend = 'basic_text'
    const store = await freshStore()
    const warn = vi.fn<() => void>()
    store.onSecretsWarning(warn)
    expect(store.obfuscatedOnly()).toBe(true)
    expect(warn).not.toHaveBeenCalled()
    await store.setSecret('tracker:a', 'one')
    await store.setSecret('tracker:b', 'two')
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['linux', 'gnome_libsecret'],
    ['linux', 'kwallet6'],
    ['darwin', 'basic_text'],
    ['win32', 'basic_text']
  ])('does not warn on %s with %s', async (system, backend) => {
    Object.defineProperty(process, 'platform', { value: system })
    fake.backend = backend
    const store = await freshStore()
    const warn = vi.fn<() => void>()
    store.onSecretsWarning(warn)
    await store.setSecret('tracker:a', 'one')
    expect(warn).not.toHaveBeenCalled()
  })
})
