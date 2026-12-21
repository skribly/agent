/*
 * This module provides the application data directory and JSON persistence helpers.
 * It also stores API credentials using encrypted system storage when available.
 *
 * App data is a few small JSON files in the user folder. A write goes through a temporary file and a rename, so an
 * interrupted write (quit, power loss) never leaves a truncated JSON. The temporary file has a random name and is
 * created exclusively (`wx`), so a file or symbolic link planted at a predictable temporary name is never written
 * through, and the rename replaces a link at the target instead of following it. Tracker and Git tokens are encrypted by the system
 * through the asynchronous safeStorage API (Keychain, DPAPI, libsecret or KWallet) and kept base64 in secrets.json, the
 * same format the former synchronous API wrote, so older entries still decrypt. setSecret and getSecret are async;
 * hasSecret only says whether a value is stored and decrypts nothing. Writes run one after another, so two saves never
 * overwrite each other's entry. When a decrypt answers shouldReEncrypt (a rotated key), the value is encrypted again
 * and written back. When encryption is unavailable or a call is rejected (a locked keyring, for example), the value
 * stays in memory for this session and is offered to the system store again on the next read; plain text never lands
 * on disk. On Linux with the basic_text backend secrets are only obfuscated, so the first save calls the warning
 * registered with onSecretsWarning, once per session.
 */
import { app, safeStorage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { envValue } from './legacy'

export const dataDir = (): string => {
  const dir = envValue('DATA_DIR') || app.getPath('userData')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

const cache = new Map<string, unknown>()

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

function shaped<T>(parsed: unknown, fallback: T): T {
  if (Array.isArray(fallback)) return Array.isArray(parsed) ? (parsed as T) : fallback
  if (!isObject(fallback)) return { ...(fallback as object), ...(parsed as object) } as T
  return isObject(parsed) ? ({ ...fallback, ...parsed } as T) : fallback
}

export function readJson<T>(name: string, fallback: T): T {
  if (cache.has(name)) return cache.get(name) as T
  const file = path.join(dataDir(), `${name}.json`)
  let value = fallback
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    value = shaped(parsed, fallback)
  } catch {
    value = fallback
  }
  cache.set(name, value)
  return value
}

export function writeJson<T>(name: string, value: T): T {
  const file = path.join(dataDir(), `${name}.json`)
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 10)}.tmp`
  try {
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { flag: 'wx' })
    fs.renameSync(tmp, file)
  } catch (error) {
    fs.rmSync(tmp, { force: true })
    throw error
  }
  cache.set(name, value)
  return value
}

const memorySecrets = new Map<string, string>()
let queue: Promise<unknown> = Promise.resolve()

const serial = <T>(task: () => Promise<T>): Promise<T> => {
  const next = queue.then(task, task)
  queue = next.catch(() => undefined)
  return next
}

const storedSecrets = (): Record<string, string> => readJson<Record<string, string>>('secrets', {})

function writeSecret(key: string, encoded: string | undefined): void {
  const all = { ...storedSecrets() }
  if (encoded === undefined) delete all[key]
  else all[key] = encoded
  writeJson('secrets', all)
}

async function encrypt(value: string): Promise<string | undefined> {
  try {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) return undefined
    return (await safeStorage.encryptStringAsync(value)).toString('base64')
  } catch {
    return undefined
  }
}

let warnSecrets: (() => void) | undefined
let warned = false

export function onSecretsWarning(show: () => void): void {
  warnSecrets = show
}

export function obfuscatedOnly(): boolean {
  if (process.platform !== 'linux') return false
  try {
    return safeStorage.getSelectedStorageBackend() === 'basic_text'
  } catch {
    return false
  }
}

function warnOnce(): void {
  if (warned || !warnSecrets || !obfuscatedOnly()) return
  warned = true
  warnSecrets()
}

async function persist(key: string, value: string): Promise<boolean> {
  const encoded = await encrypt(value)
  if (encoded === undefined) return false
  if (memorySecrets.get(key) === value) memorySecrets.delete(key)
  writeSecret(key, encoded)
  return true
}

export function setSecret(key: string, value: string | undefined): Promise<void> {
  return serial(async () => {
    if (!value) {
      memorySecrets.delete(key)
      writeSecret(key, undefined)
      return
    }
    memorySecrets.set(key, value)
    if (!(await persist(key, value))) writeSecret(key, undefined)
    warnOnce()
  })
}

async function readStored(key: string): Promise<string | undefined> {
  const stored = storedSecrets()[key]
  if (!stored) return undefined
  try {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(stored, 'base64'))
    if (shouldReEncrypt) await serial(async () => storedSecrets()[key] === stored && persist(key, result))
    return result
  } catch {
    return undefined
  }
}

export async function getSecret(key: string): Promise<string | undefined> {
  const pending = memorySecrets.get(key)
  if (pending !== undefined) await serial(async () => memorySecrets.get(key) === pending && persist(key, pending))
  return memorySecrets.get(key) ?? readStored(key)
}

export const hasSecret = (key: string): boolean => memorySecrets.has(key) || Boolean(storedSecrets()[key])

export const encryptedSecret = (key: string): string | undefined => storedSecrets()[key]
