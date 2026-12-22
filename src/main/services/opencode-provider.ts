/*
 * Sets up an OpenAI-compatible provider for OpenCode from Settings. It edits OpenCode's own configuration file
 * (opencode.json or opencode.jsonc in its config folder), which lies outside the app's data folder, so it works in two
 * steps: the preview shows the file and the entry, and only an explicit apply writes. The edit is made in place with
 * jsonc-parser (comments and unrelated keys stay), the file is copied to backups/opencode of the data folder first, and
 * only the entry at `provider.<id>` changes. The entry holds the name of an environment variable for the key, never the
 * key. A provider that was not written in this shape (it has another package or a literal key) is listed but never
 * replaced or removed.
 */
import fs from 'node:fs'
import path from 'node:path'
import { applyEdits, modify, parse } from 'jsonc-parser'
import {
  providerEntry,
  readProvider,
  validateProvider,
  type OpencodeProviderAction,
  type OpencodeProviderInput,
  type OpencodeProviderState
} from '@shared/opencode-provider'
import { agentFile, backupFile, formatting, parseConfig, writeText, type GuardEnv } from './agent-guard'

type Env = Pick<GuardEnv, 'home' | 'env' | 'dataDir' | 'now'>

const readIfExists = (file: string): string | undefined => {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

function state(file: string, text: string | undefined): OpencodeProviderState {
  const config = parseConfig(text ?? '', file)
  const box = (config.provider && typeof config.provider === 'object' ? config.provider : {}) as Record<string, unknown>
  return {
    file,
    exists: text !== undefined,
    providers: Object.entries(box).flatMap(([id, v]) => {
      const info = readProvider(id, v)
      return info ? [info] : []
    })
  }
}

export function opencodeProvider(
  g: Env,
  action: OpencodeProviderAction,
  input?: Partial<OpencodeProviderInput>
): OpencodeProviderState {
  if (!['list', 'preview', 'apply', 'remove'].includes(action as string)) throw new Error('Niepoprawne dane dostawcy.')
  if (action !== 'list' && (typeof input !== 'object' || input === null || Array.isArray(input)))
    throw new Error('Niepoprawne dane dostawcy.')
  const file = agentFile('opencode', g)
  const text = readIfExists(file)
  const current = state(file, text)
  if (action === 'list') return current
  if (action === 'remove') {
    const id = String(input?.id || '')
    const found = current.providers.find((p) => p.id === id)
    if (!found) throw new Error('Nie ma takiego dostawcy w konfiguracji OpenCode.')
    if (!found.owned) throw new Error('Tego dostawcę dodano poza Skribly, więc Skribly go nie usuwa.')
    backupFile(g as GuardEnv, 'opencode' as never, file)
    const base = text ?? '{}\n'
    writeText(
      file,
      applyEdits(base, modify(base, ['provider', id], undefined, { formattingOptions: formatting(base) }))
    )
    return state(file, readIfExists(file))
  }
  const clean = validateProvider(input as OpencodeProviderInput)
  const existing = current.providers.find((p) => p.id === clean.id)
  if (existing && !existing.owned)
    throw new Error('Dostawca o tym identyfikatorze już istnieje i nie został dodany przez Skribly.')
  const entry = providerEntry(clean)
  if (action === 'preview')
    return {
      ...current,
      preview: { replaces: Boolean(existing), entry: JSON.stringify({ provider: { [clean.id]: entry } }, null, 2) }
    }
  backupFile(g as GuardEnv, 'opencode' as never, file)
  const base = text?.trim() ? text : '{}\n'
  const next = applyEdits(base, modify(base, ['provider', clean.id], entry, { formattingOptions: formatting(base) }))
  const after = parse(next, [], { allowTrailingComma: true })
  if (!after || typeof after !== 'object') throw new Error('Nie udało się bezpiecznie zmienić konfiguracji OpenCode.')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  writeText(file, next.endsWith('\n') ? next : `${next}\n`)
  return state(file, readIfExists(file))
}
