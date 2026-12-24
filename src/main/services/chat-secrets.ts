/*
 * The secrets a person stores from the chat composer. A value is kept through the encrypted secrets of store.ts under
 * `chat:<NAME>` and never goes back to the window; `chat-secrets.json` holds only the names, which the composer lists.
 */
import { isSecretName, MAX_SECRET, parseSecretNames } from '@shared/chat-secrets'
import { getSecret, readJson, setSecret, writeJson } from '../store'

const FILE = 'chat-secrets'
const keyOf = (name: string): string => `chat:${name}`

export const chatSecrets = (): string[] => parseSecretNames(readJson<string[]>(FILE, []))

export async function chatSecretSave(name: unknown, value: unknown): Promise<string[]> {
  if (!isSecretName(name)) throw new Error('Niepoprawna nazwa sekretu.')
  if (typeof value !== 'string' || !value.trim() || value.length > MAX_SECRET)
    throw new Error('Niepoprawna wartość sekretu.')
  await setSecret(keyOf(name), value.trim())
  const next = [...new Set([...chatSecrets(), name])].toSorted()
  writeJson(FILE, next)
  return next
}

export async function chatSecretRemove(name: unknown): Promise<string[]> {
  if (!isSecretName(name)) throw new Error('Niepoprawna nazwa sekretu.')
  await setSecret(keyOf(name), undefined)
  const next = chatSecrets().filter((item) => item !== name)
  writeJson(FILE, next)
  return next
}

export async function chatSecretEnv(names: unknown): Promise<Record<string, string>> {
  const values = await Promise.all(
    parseSecretNames(names).map(async (name): Promise<[string, string | undefined]> => [
      name,
      await getSecret(keyOf(name))
    ])
  )
  return Object.fromEntries(values.filter((pair): pair is [string, string] => Boolean(pair[1])))
}
