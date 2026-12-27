/*
 * Secrets of a chat message. A key in a pasted draft is taken out of the text and leaves a reference such as
 * `$VAULT_GITHUB`; the value is stored apart from the chat and reaches the agent only as an environment variable of its
 * process. Every name starts with `VAULT_`, so a stored secret can never replace a variable that an agent or the system
 * reads for itself (an `ANTHROPIC_API_KEY` in the environment would change how Claude Code signs in and is billed). `hideSecrets` puts the
 * name back in place of a value an agent repeats, as it is or escaped inside JSON, the longest value first; of a value
 * with many lines also a single long line, and of a private key its block and its rows, read with real line breaks also
 * when the value was written with escaped ones. A block taken out of a quote is held without the quote marks of its lines.
 */
import { pemBlocks } from './pem-text'
import { findKeys } from './secret-text'

export const SECRET_PREFIX = 'VAULT_'
export const MAX_SECRET = 20_000

export interface DraftSecret {
  name: string
  value: string
}

export const isSecretName = (name: unknown): name is string =>
  typeof name === 'string' && /^VAULT_[A-Z0-9_]{1,56}$/.test(name)

export function secretName(input: string): string {
  const body = input
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+/, '')
    .replace(/^VAULT_+/, '')
    .replace(/_+$/, '')
    .slice(0, 56)
  return body ? SECRET_PREFIX + body : ''
}

export function freeName(label: string, taken: readonly string[]): string {
  const base = secretName(label) || `${SECRET_PREFIX}VALUE`
  let name = base
  for (let n = 2; taken.includes(name); n++) name = `${base.slice(0, 58)}_${n}`
  return name
}

const unquoted = (value: string): string =>
  /\n/.test(value) && !/\n(?!>)/.test(value) ? value.replace(/\n> ?/g, '\n') : value

export function takeKeys(text: string, taken: readonly string[]): { text: string; secrets: DraftSecret[] } {
  const secrets: DraftSecret[] = []
  let out = ''
  let from = 0
  for (const hit of findKeys(text)) {
    const value = unquoted(text.slice(hit.start, hit.end))
    let secret = secrets.find((s) => s.value === value)
    if (!secret) {
      secret = { name: freeName(hit.label, [...taken, ...secrets.map((s) => s.name)]), value }
      secrets.push(secret)
    }
    out += `${text.slice(from, hit.start)}$${secret.name}`
    from = hit.end
  }
  return { text: out + text.slice(from), secrets }
}

export const swapReference = (text: string, name: string, value: string): string =>
  text.replace(new RegExp(`\\$${name}\\b`, 'g'), () => value)

export const parseSecretNames = (raw: unknown): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter(isSecretName))].slice(0, 50) : []

export function withSecretNote(prompt: string, names: readonly string[] | undefined): string {
  if (!names?.length || prompt.startsWith('/')) return prompt
  const list = names.map((name) => `$${name}`).join(', ')
  return `${prompt}\n\nSecrets for this chat are set as environment variables of your process: ${list}. Use them by name in commands. Never print a value or write it to a file.`
}

const decoded = (value: string): string => value.replace(/\\{1,4}r/g, '').replace(/\\{1,4}n/g, '\n')

const blocksOf = (text: string): string[] => pemBlocks(text).map(([start, end]) => text.slice(start, end))

const rowsOf = (text: string, least: number): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length >= least && /^[\w+/=-]+$/.test(line))

function partsOf(value: string): string[] {
  const plain = decoded(value)
  const blocks = blocksOf(plain)
  const rows = [...blocks.flatMap((block) => rowsOf(block, 16)), ...rowsOf(plain, 40)]
  return [...new Set([value, ...blocksOf(value), ...blocks, ...rows])]
}

export function hideSecrets(text: string, env: Readonly<Record<string, string>>): string {
  const values = Object.entries(env)
    .filter(([, value]) => value.length >= 6)
    .flatMap(([name, value]) =>
      partsOf(value).flatMap((part) => [part, JSON.stringify(part).slice(1, -1)].map((form) => ({ name, form })))
    )
    .toSorted((a, b) => b.form.length - a.form.length)
  return values.reduce((out, { name, form }) => out.replaceAll(form, () => `$${name}`), text)
}
