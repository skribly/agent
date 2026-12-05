/*
 * The hidden start flag `--self-test-secrets`: the release workflow runs it on each packaged app (scripts/release-smoke.mjs)
 * to prove that the system password store works through the asynchronous safeStorage API.
 *
 * index.ts calls runSecretsSelfTest before it takes the single-instance lock or opens a window, so a running copy of the
 * app can neither swallow the test nor be disturbed by it. Once Electron is ready the test checks that asynchronous
 * encryption is available, writes a throwaway secret through store.ts, checks that secrets.json holds it encrypted and
 * not as plain text, reads it, reads it again, deletes it and checks that it is gone. On Linux it also fails when the
 * backend is basic_text, which only obfuscates. It prints one line per step to stderr and exits 0 when every step
 * passed, 1 otherwise or after 60 seconds. The throwaway key is removed on every path.
 */
import { app, safeStorage } from 'electron'
import { randomBytes, randomUUID } from 'node:crypto'
import { encryptedSecret, getSecret, hasSecret, obfuscatedOnly, setSecret } from '../store'

export const SELF_TEST_SECRETS = '--self-test-secrets'

export const selfTestingSecrets = (argv: readonly string[] = process.argv): boolean => argv.includes(SELF_TEST_SECRETS)

const LIMIT_MS = 60_000

const say = (line: string) => process.stderr.write(`self-test-secrets: ${line}\n`)

function check(ok: boolean, step: string): void {
  if (!ok) throw new Error(step)
  say(`ok   ${step}`)
}

export async function secretsSelfTest(): Promise<boolean> {
  const key = `self-test:${randomUUID()}`
  const value = randomBytes(24).toString('base64url')
  try {
    check(await safeStorage.isAsyncEncryptionAvailable(), 'asynchronous encryption is available')
    if (process.platform === 'linux') say(`backend ${safeStorage.getSelectedStorageBackend()}`)
    check(!obfuscatedOnly(), 'the backend encrypts (not basic_text)')
    await setSecret(key, value)
    const stored = encryptedSecret(key)
    check(Boolean(stored) && !stored?.includes(value), 'written to secrets.json encrypted')
    check((await getSecret(key)) === value, 'read back')
    check((await getSecret(key)) === value, 'read again')
    await setSecret(key, undefined)
    check(!hasSecret(key) && (await getSecret(key)) === undefined, 'deleted')
    return true
  } catch (error) {
    say(`FAIL ${(error as Error).message}`)
    return false
  } finally {
    if (hasSecret(key)) await setSecret(key, undefined).catch(() => undefined)
  }
}

export function runSecretsSelfTest(): void {
  app.dock?.hide()
  const timer = setTimeout(() => {
    say(`FAIL no result within ${LIMIT_MS / 1000} s`)
    app.exit(1)
  }, LIMIT_MS)
  void (async () => {
    await app.whenReady()
    const passed = await secretsSelfTest()
    clearTimeout(timer)
    app.exit(passed ? 0 : 1)
  })()
}
